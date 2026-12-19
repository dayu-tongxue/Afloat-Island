use serde::Serialize;
use std::net::Ipv4Addr;
use windows::Win32::{
    NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp},
    Networking::WinSock::{AF_INET, IpDadStatePreferred, SOCKADDR_IN},
};

#[derive(Clone, Serialize)]
pub struct Adapter {
    pub ip: Ipv4Addr,
    pub name: String,
    #[serde(skip)]
    priority: (u8, bool, u32),
}

pub fn adapters() -> Result<Vec<Adapter>, String> {
    let mut size = 15_000u32;
    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER
        | GAA_FLAG_INCLUDE_GATEWAYS;
    for _ in 0..3 {
        // The API writes aligned structures and their linked lists into this buffer.
        let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        let result = unsafe { GetAdaptersAddresses(AF_INET.0.into(), flags, None, Some(first), &mut size) };
        if result == 111 { continue; }
        if result == 232 { return Ok(vec![]); }
        if result != 0 { return Err(format!("无法读取局域网网卡（Windows 错误 {result}）。")); }

        let mut rows = Vec::new();
        let mut next = first;
        unsafe {
            while let Some(adapter) = next.as_ref() {
                next = adapter.Next;
                let kind = match adapter.IfType {
                    71 => 0, // IEEE 802.11
                    6 => 1,  // Ethernet
                    _ => continue,
                };
                if adapter.OperStatus != IfOperStatusUp || adapter.PhysicalAddressLength == 0 { continue; }
                let name = adapter.FriendlyName.to_string().unwrap_or_default();
                let description = adapter.Description.to_string().unwrap_or_default();
                let identity = format!("{name} {description}").to_ascii_lowercase();
                if ["virtual", "vethernet", "vpn", "wireguard", "wintun", "tap-", "hyper-v", "tailscale", "zerotier"]
                    .iter().any(|word| identity.contains(word)) { continue; }
                let mut address = adapter.FirstUnicastAddress;
                while let Some(entry) = address.as_ref() {
                    address = entry.Next;
                    if entry.DadState != IpDadStatePreferred { continue; }
                    if entry.Address.iSockaddrLength < std::mem::size_of::<SOCKADDR_IN>() as i32 { continue; }
                    let Some(socket) = entry.Address.lpSockaddr.cast::<SOCKADDR_IN>().as_ref() else { continue };
                    if socket.sin_family != AF_INET { continue; }
                    let ip = Ipv4Addr::from(socket.sin_addr.S_un.S_addr.to_ne_bytes());
                    if ip.is_private() {
                        rows.push(Adapter { ip, name: name.clone(), priority:(kind, adapter.FirstGatewayAddress.is_null(), adapter.Ipv4Metric) });
                    }
                }
            }
        }
        rows.sort_by_key(|entry| (entry.priority, entry.ip));
        let mut seen = std::collections::HashSet::new();
        rows.retain(|entry| seen.insert(entry.ip));
        return Ok(rows);
    }
    Err("网卡正在变化，请重试。".into())
}
