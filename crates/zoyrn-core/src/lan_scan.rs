use crate::error::{Result, ZoyrnError};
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalNicInfo {
    pub name: String,
    pub ip: String,
    pub mask: String,
    pub cidr: String,
    pub mac: Option<String>,
    pub gateway: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HostDiagResult {
    pub ip: String,
    pub reachable: bool,
    pub ping_ms: Option<u64>,
    pub open_ports: Vec<u16>,
    pub mac: Option<String>,
    pub vendor: Option<String>,
    pub raw_summary: String,
}

fn is_rfc1918(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

fn is_builtin_local_intranet(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    is_rfc1918(ip)
        || (a == 100 && (64..=127).contains(&b)) // RFC 6598 CGNAT / corporate intranet
        || (a == 169 && b == 254) // RFC 3927 link-local direct bench ethernet
}

fn is_forbidden_special_ip(ip: Ipv4Addr) -> bool {
    let [a, _, _, _] = ip.octets();
    a == 0 || a == 127 || a >= 224
}

fn mask_to_prefix(mask: Ipv4Addr) -> u32 {
    u32::from(mask).count_ones()
}

fn compute_suggested_cidr(ip: Ipv4Addr, mask: Ipv4Addr) -> String {
    let prefix = mask_to_prefix(mask).clamp(22, 30);
    let mask_u32 = !0u32 << (32 - prefix);
    let net = Ipv4Addr::from(u32::from(ip) & mask_u32);
    format!("{net}/{prefix}")
}

fn parse_cidr_bounds(cidr: &str) -> Result<(u32, u32, u32)> {
    let (ip_str, prefix_str) = cidr
        .trim()
        .split_once('/')
        .ok_or_else(|| ZoyrnError::Invalid(format!("invalid CIDR (expected ip/prefix): {cidr}")))?;
    let base_ip: Ipv4Addr = ip_str
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("invalid IPv4 address: {ip_str}")))?;
    let prefix: u32 = prefix_str
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("invalid CIDR prefix: {prefix_str}")))?;
    if !(22..=30).contains(&prefix) {
        return Err(ZoyrnError::Security(format!(
            "LAN scan CIDR prefix /{prefix} rejected: must be between /22 and /30 (max 1022 hosts)"
        )));
    }
    let mask: u32 = !0u32 << (32 - prefix);
    let net = u32::from(base_ip) & mask;
    let bcast = net | !mask;
    Ok((net, bcast, prefix))
}

/// Parse Windows `ipconfig /all` (both English and Simplified Chinese) into local IPv4 NIC records.
pub fn parse_ipconfig_output(raw: &str) -> Vec<LocalNicInfo> {
    let ip_re = Regex::new(r"(\d{1,3}(?:\.\d{1,3}){3})").unwrap();
    let mac_re = Regex::new(r"([0-9A-Fa-f]{2}(?:-[0-9A-Fa-f]{2}){5})").unwrap();

    let mut nics = Vec::new();
    let mut cur_name: Option<String> = None;
    let mut cur_ip: Option<Ipv4Addr> = None;
    let mut cur_mask: Option<Ipv4Addr> = None;
    let mut cur_mac: Option<String> = None;
    let mut cur_gw: Option<String> = None;

    let flush = |nics: &mut Vec<LocalNicInfo>,
                 name: &mut Option<String>,
                 ip: &mut Option<Ipv4Addr>,
                 mask: &mut Option<Ipv4Addr>,
                 mac: &mut Option<String>,
                 gw: &mut Option<String>| {
        if let (Some(n), Some(addr)) = (name.take(), ip.take()) {
            if !is_forbidden_special_ip(addr) {
                let m = mask.take().unwrap_or(Ipv4Addr::new(255, 255, 255, 0));
                nics.push(LocalNicInfo {
                    name: n,
                    ip: addr.to_string(),
                    mask: m.to_string(),
                    cidr: compute_suggested_cidr(addr, m),
                    mac: mac.take(),
                    gateway: gw.take(),
                });
            }
        }
        *mask = None;
        *mac = None;
        *gw = None;
    };

    for line in raw.lines() {
        let trimmed = line.trim();
        if !line.starts_with(' ') && !line.starts_with('\t') && trimmed.ends_with(':') {
            flush(
                &mut nics,
                &mut cur_name,
                &mut cur_ip,
                &mut cur_mask,
                &mut cur_mac,
                &mut cur_gw,
            );
            cur_name = Some(trimmed.trim_end_matches(':').to_string());
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("physical address") || trimmed.contains("物理地址") {
            if let Some(cap) = mac_re.captures(trimmed) {
                cur_mac = Some(cap[1].replace('-', ":").to_ascii_uppercase());
            }
        } else if lower.contains("ipv4 address") || trimmed.contains("IPv4 地址") {
            if let Some(cap) = ip_re.captures(trimmed) {
                if let Ok(ip) = cap[1].parse::<Ipv4Addr>() {
                    cur_ip = Some(ip);
                }
            }
        } else if lower.contains("subnet mask") || trimmed.contains("子网掩码") {
            if let Some(cap) = ip_re.captures(trimmed) {
                if let Ok(m) = cap[1].parse::<Ipv4Addr>() {
                    cur_mask = Some(m);
                }
            }
        } else if lower.contains("default gateway") || trimmed.contains("默认网关") {
            if let Some(cap) = ip_re.captures(trimmed) {
                cur_gw = Some(cap[1].to_string());
            }
        }
    }
    flush(
        &mut nics,
        &mut cur_name,
        &mut cur_ip,
        &mut cur_mask,
        &mut cur_mac,
        &mut cur_gw,
    );
    nics
}

/// Detect active local IPv4 network interfaces (including non-RFC1918 corporate ranges like 129.168.x.x).
pub fn detect_local_nics() -> Vec<LocalNicInfo> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("ipconfig");
        cmd.arg("/all");
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if let Ok(out) = cmd.output() {
            let text = String::from_utf8_lossy(&out.stdout);
            let parsed = parse_ipconfig_output(&text);
            if !parsed.is_empty() {
                return parsed;
            }
        }
    }

    // Portable fallback using UDP route lookup (no packet actually sent)
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("192.0.2.1:80").is_ok() {
            if let Ok(SocketAddr::V4(v4)) = sock.local_addr() {
                let ip = *v4.ip();
                if !is_forbidden_special_ip(ip) {
                    let mask = Ipv4Addr::new(255, 255, 255, 0);
                    return vec![LocalNicInfo {
                        name: "默认本机网卡".into(),
                        ip: ip.to_string(),
                        mask: mask.to_string(),
                        cidr: compute_suggested_cidr(ip, mask),
                        mac: None,
                        gateway: None,
                    }];
                }
            }
        }
    }
    Vec::new()
}

/// Validate CIDR with 3-tier corporate intranet safety:
/// 1) Always enforce /22../30 host cap & reject loopback/multicast/unspecified;
/// 2) Auto-allow RFC1918 + RFC6598 (100.64/10) + Link-Local (169.254/16) + any detected local NIC subnet;
/// 3) Allow corporate custom intranet subnets (e.g. 129.168.x.x/24) when `allow_custom_intranet = true`.
pub fn parse_lan_cidr(
    cidr: &str,
    allow_custom_intranet: bool,
    local_nic_cidrs: &[String],
) -> Result<Vec<Ipv4Addr>> {
    let (net, bcast, _prefix) = parse_cidr_bounds(cidr)?;
    let start = Ipv4Addr::from(net);
    let end = Ipv4Addr::from(bcast);

    if is_forbidden_special_ip(start) || is_forbidden_special_ip(end) {
        return Err(ZoyrnError::Security(format!(
            "loopback / multicast / reserved subnet rejected: {cidr}"
        )));
    }

    let matches_local_nic = local_nic_cidrs.iter().any(|nic_cidr| {
        if let Ok((n_net, n_bcast, _)) = parse_cidr_bounds(nic_cidr) {
            net <= n_bcast && bcast >= n_net
        } else {
            false
        }
    });

    if !allow_custom_intranet
        && !matches_local_nic
        && (!is_builtin_local_intranet(start) || !is_builtin_local_intranet(end))
    {
        return Err(ZoyrnError::Security(format!(
            "非标准私有网段已被默认拦截（{cidr}）。如贵司使用 129.168.x.x 等企业内网段，请勾选「允许企业自定义内网段」或直接选择本机网卡网段"
        )));
    }

    let mut out = Vec::new();
    for addr in (net + 1)..bcast {
        out.push(Ipv4Addr::from(addr));
    }
    Ok(out)
}

/// Backward-compatible wrapper strictly enforcing built-in private ranges.
pub fn parse_private_cidr(cidr: &str) -> Result<Vec<Ipv4Addr>> {
    parse_lan_cidr(cidr, false, &[])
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

/// Unprivileged bounded IPOP-style LAN scan with optional corporate custom intranet support.
pub fn scan_lan_with_options(
    cidr: &str,
    ports: &[u16],
    timeout_ms: u64,
    allow_custom_intranet: bool,
) -> Result<Vec<LanHost>> {
    let local_cidrs: Vec<String> = detect_local_nics().into_iter().map(|n| n.cidr).collect();
    let ips = parse_lan_cidr(cidr, allow_custom_intranet, &local_cidrs)?;
    let probe_ports: Vec<u16> = if ports.is_empty() {
        vec![22, 80, 443, 445, 3389, 8080, 37310]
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

/// Backward-compatible bounded LAN scan entrypoint.
pub fn scan_private_lan(cidr: &str, ports: &[u16], timeout_ms: u64) -> Result<Vec<LanHost>> {
    scan_lan_with_options(cidr, ports, timeout_ms, false)
}

/// IPOP-style single-host Ping + TCP port connectivity & ARP/OUI quick diagnostics.
pub fn ping_and_probe_host(ip_str: &str, ports: &[u16]) -> Result<HostDiagResult> {
    let ip: Ipv4Addr = ip_str
        .trim()
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("无效的 IPv4 地址: {ip_str}")))?;
    if is_forbidden_special_ip(ip) {
        return Err(ZoyrnError::Security(format!(
            "禁止探测环回或组播地址: {ip}"
        )));
    }

    let mut ping_ms: Option<u64> = None;
    let mut ping_ok = false;
    let t0 = Instant::now();

    let mut cmd = Command::new("ping");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.args(["-n", "1", "-w", "600", &ip.to_string()]);
        cmd.creation_flags(0x08000000);
    }
    #[cfg(not(target_os = "windows"))]
    {
        cmd.args(["-c", "1", "-W", "1", &ip.to_string()]);
    }
    if let Ok(out) = cmd.output() {
        if out.status.success() {
            ping_ok = true;
            ping_ms = Some(t0.elapsed().as_millis().max(1) as u64);
        }
    }

    let probe_ports: Vec<u16> = if ports.is_empty() {
        vec![22, 80, 443, 445, 3389, 8080, 37310]
    } else {
        ports.to_vec()
    };
    let mut open_ports = Vec::new();
    let timeout = Duration::from_millis(250);
    for &p in &probe_ports {
        let addr = SocketAddr::from((ip, p));
        if TcpStream::connect_timeout(&addr, timeout).is_ok() {
            open_ports.push(p);
        }
    }

    let arp = read_system_arp_table();
    let ip_key = ip.to_string();
    let mac = arp.get(&ip_key).cloned();
    let vendor = mac.as_deref().and_then(lookup_oui_vendor).map(String::from);
    let reachable = ping_ok || !open_ports.is_empty() || mac.is_some();

    let raw_summary = if reachable {
        format!(
            "可达 · ICMP {} · 开放端口 {} · MAC {}",
            ping_ms
                .map(|m| format!("{m}ms"))
                .unwrap_or_else(|| "未响应(可能禁Ping)".into()),
            if open_ports.is_empty() {
                "无".into()
            } else {
                open_ports
                    .iter()
                    .map(u16::to_string)
                    .collect::<Vec<_>>()
                    .join(",")
            },
            mac.as_deref().unwrap_or("跨网段/未知")
        )
    } else {
        "目标不可达（Ping 超时且探测端口无响应）".into()
    };

    Ok(HostDiagResult {
        ip: ip_key,
        reachable,
        ping_ms,
        open_ports,
        mac,
        vendor,
        raw_summary,
    })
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
    fn test_corporate_non_rfc1918_129_subnet_via_local_nic_or_custom_flag() {
        // 129.168.10.0/24 blocked by default if not on local NIC
        assert!(parse_lan_cidr("129.168.10.0/24", false, &[]).is_err());
        // Allowed automatically when matching a local NIC subnet!
        let via_nic =
            parse_lan_cidr("129.168.10.0/30", false, &["129.168.10.0/24".to_string()]).unwrap();
        assert_eq!(via_nic.len(), 2);
        // Allowed when user explicitly opts in to corporate custom intranet
        let via_flag = parse_lan_cidr("129.168.10.0/30", true, &[]).unwrap();
        assert_eq!(via_flag.len(), 2);
        // CGNAT 100.64.x.x allowed by default
        assert!(parse_lan_cidr("100.64.1.0/30", false, &[]).is_ok());
        // Loopback & multicast ALWAYS rejected even with custom flag
        assert!(parse_lan_cidr("127.0.0.0/30", true, &[]).is_err());
        assert!(parse_lan_cidr("224.0.0.0/30", true, &[]).is_err());
    }

    #[test]
    fn test_parse_ipconfig_chinese_and_english_outputs() {
        let sample = "\
以太网适配器 以太网:\n\
   物理地址. . . . . . . . . . . . . : 00-1E-10-AA-BB-CC\n\
   IPv4 地址 . . . . . . . . . . . . : 129.168.10.45(首选)\n\
   子网掩码  . . . . . . . . . . . . : 255.255.255.0\n\
   默认网关. . . . . . . . . . . . . : 129.168.10.1\n\
\n\
Ethernet adapter LabBench:\n\
   Physical Address. . . . . . . . . : D8-3A-DD-11-22-33\n\
   IPv4 Address. . . . . . . . . . . : 192.168.8.12(Preferred)\n\
   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n\
";
        let nics = parse_ipconfig_output(sample);
        assert_eq!(nics.len(), 2);
        assert_eq!(nics[0].ip, "129.168.10.45");
        assert_eq!(nics[0].cidr, "129.168.10.0/24");
        assert_eq!(nics[0].mac.as_deref(), Some("00:1E:10:AA:BB:CC"));
        assert_eq!(nics[1].cidr, "192.168.8.0/24");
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
