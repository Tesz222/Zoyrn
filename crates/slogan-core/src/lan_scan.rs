use crate::error::{Result, SloganError};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::process::Command;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanHost {
    pub ip: String,
    pub hostname: Option<String>,
    pub mac: Option<String>,
    pub vendor: Option<String>,
    pub open_ports: Vec<u16>,
    pub rtt_ms: Option<u64>,
}

fn is_rfc1918(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

/// Validate CIDR is strictly within RFC 1918 private ranges and prefix >= 22 (<= 1024 hosts).
pub fn parse_private_cidr(cidr: &str) -> Result<Vec<Ipv4Addr>> {
    let (ip_str, prefix_str) = cidr
        .trim()
        .split_once('/')
        .ok_or_else(|| SloganError::Invalid(format!("invalid CIDR (expected ip/prefix): {cidr}")))?;
    let base_ip: Ipv4Addr = ip_str
        .parse()
        .map_err(|_| SloganError::Invalid(format!("invalid IPv4 address: {ip_str}")))?;
    let prefix: u32 = prefix_str
        .parse()
        .map_err(|_| SloganError::Invalid(format!("invalid CIDR prefix: {prefix_str}")))?;

    if !(22..=30).contains(&prefix) {
        return Err(SloganError::Security(format!(
            "LAN scan CIDR prefix /{prefix} rejected: must be between /22 and /30 (max 1022 hosts)"
        )));
    }
    let mask: u32 = !0u32 << (32 - prefix);
    let net = u32::from(base_ip) & mask;
    let bcast = net | !mask;
    let start = Ipv4Addr::from(net);
    let end = Ipv4Addr::from(bcast);
    if !is_rfc1918(start) || !is_rfc1918(end) {
        return Err(SloganError::Security(format!(
            "public or non-RFC1918 subnet rejected: {cidr}"
        )));
    }

    let mut out = Vec::new();
    for addr in (net + 1)..bcast {
        out.push(Ipv4Addr::from(addr));
    }
    Ok(out)
}

pub fn parse_arp_table(raw: &str) -> HashMap<String, String> {
    let re = Regex::new(
        r"(\d{1,3}(?:\.\d{1,3}){3})\s+(?:0x[0-9a-fA-F]+\s+0x[0-9a-fA-F]+\s+)?([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})",
    )
    .unwrap();
    let mut map = HashMap::new();
    for cap in re.captures_iter(raw) {
        let ip = cap[1].to_string();
        let mac = cap[2].replace('-', ":").to_ascii_uppercase();
        if mac != "00:00:00:00:00:00" && mac != "FF:FF:FF:FF:FF:FF" {
            map.insert(ip, mac);
        }
    }
    map
}

pub fn lookup_oui_vendor(mac: &str) -> Option<&'static str> {
    let norm = mac.replace('-', ":").to_ascii_uppercase();
    let prefix = norm.get(0..8)?;
    match prefix {
        "00:1E:10" | "00:E0:FC" | "48:46:FB" | "70:8C:B6" => Some("Huawei"),
        "D8:3A:DD" | "B8:27:EB" | "DC:A6:32" | "E4:5F:01" => Some("Raspberry Pi"),
        "24:0A:C4" | "30:AE:A4" | "7C:DF:A1" => Some("Espressif"),
        "00:1B:21" | "3C:97:0E" | "A4:4C:C8" => Some("Intel / Dell / Lenovo"),
        "3C:22:FB" | "A8:86:DD" | "F0:18:98" => Some("Apple"),
        "00:50:56" | "00:0C:29" => Some("VMware"),
        "08:00:27" => Some("VirtualBox"),
        _ => None,
    }
}

pub fn read_system_arp_table() -> HashMap<String, String> {
    #[cfg(target_os = "linux")]
    if let Ok(raw) = std::fs::read_to_string("/proc/net/arp") {
        return parse_arp_table(&raw);
    }
    let mut cmd = Command::new("arp");
    cmd.arg("-a");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    if let Ok(out) = cmd.output() {
        let raw = String::from_utf8_lossy(&out.stdout);
        return parse_arp_table(&raw);
    }
    HashMap::new()
}

/// Unprivileged bounded IPOP-style LAN scan on a validated private CIDR.
pub fn scan_private_lan(cidr: &str, ports: &[u16], timeout_ms: u64) -> Result<Vec<LanHost>> {
    let ips = parse_private_cidr(cidr)?;
    let probe_ports: Vec<u16> = if ports.is_empty() {
        vec![22, 80, 443, 445, 3389, 8080]
    } else {
        ports.to_vec()
    };
    let timeout = Duration::from_millis(timeout_ms.clamp(50, 1000));

    let mut handles = Vec::new();
    let chunk_size = (ips.len() / 32).max(1);
    for chunk in ips.chunks(chunk_size) {
        let chunk_vec = chunk.to_vec();
        let ports_clone = probe_ports.clone();
        handles.push(std::thread::spawn(move || {
            let mut found = Vec::new();
            for ip in chunk_vec {
                let mut open = Vec::new();
                let mut best_rtt: Option<u64> = None;
                for &p in &ports_clone {
                    let t0 = Instant::now();
                    let addr = SocketAddr::from((ip, p));
                    if TcpStream::connect_timeout(&addr, timeout).is_ok() {
                        open.push(p);
                        let rtt = t0.elapsed().as_millis() as u64;
                        best_rtt = Some(best_rtt.map_or(rtt, |cur| cur.min(rtt)));
                    }
                }
                if !open.is_empty() {
                    found.push((ip.to_string(), open, best_rtt));
                }
            }
            found
        }));
    }

    let mut results_map: HashMap<String, (Vec<u16>, Option<u64>)> = HashMap::new();
    for h in handles {
        if let Ok(list) = h.join() {
            for (ip, open, rtt) in list {
                results_map.insert(ip, (open, rtt));
            }
        }
    }

    let arp = read_system_arp_table();
    let mut hosts = Vec::new();
    for ip in ips {
        let ip_s = ip.to_string();
        let mac = arp.get(&ip_s).cloned();
        let probe = results_map.remove(&ip_s);
        if mac.is_some() || probe.is_some() {
            let vendor = mac.as_deref().and_then(lookup_oui_vendor).map(String::from);
            let (open_ports, rtt_ms) = probe.unwrap_or_else(|| (vec![], None));
            hosts.push(LanHost {
                ip: ip_s,
                hostname: None,
                mac,
                vendor,
                open_ports,
                rtt_ms,
            });
        }
    }
    Ok(hosts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_lan_cidr_rejects_public_ip_and_over_22() {
        assert!(parse_private_cidr("8.8.8.0/24").is_err());
        assert!(parse_private_cidr("10.0.0.0/16").is_err());
        assert!(parse_private_cidr("192.168.1.0/20").is_err());
        let ips = parse_private_cidr("192.168.1.0/30").unwrap();
        assert_eq!(ips.len(), 2);
        assert_eq!(ips[0], Ipv4Addr::new(192, 168, 1, 1));
        assert_eq!(ips[1], Ipv4Addr::new(192, 168, 1, 2));
    }

    #[test]
    fn test_arp_parser_windows_and_linux_and_oui_lookup() {
        let win_arp = "  192.168.1.10          00-1e-10-aa-bb-cc     dynamic\n";
        let linux_arp = "192.168.1.20 0x1 0x2 d8:3a:dd:11:22:33 * eth0\n";
        let m1 = parse_arp_table(win_arp);
        assert_eq!(
            m1.get("192.168.1.10").map(String::as_str),
            Some("00:1E:10:AA:BB:CC")
        );
        assert_eq!(lookup_oui_vendor("00:1E:10:AA:BB:CC"), Some("Huawei"));
        let m2 = parse_arp_table(linux_arp);
        assert_eq!(
            m2.get("192.168.1.20").map(String::as_str),
            Some("D8:3A:DD:11:22:33")
        );
        assert_eq!(lookup_oui_vendor("D8:3A:DD:11:22:33"), Some("Raspberry Pi"));
    }
}
