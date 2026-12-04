import net from 'node:net';
function isPrivateOrReservedIpv4(ip) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
        return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127)
        return true;
    if (a === 169 && b === 254)
        return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31)
        return true;
    if (a === 192 && b === 168)
        return true;
    if (a === 100 && b >= 64 && b <= 127)
        return true; // CGNAT
    return false;
}
function isPrivateOrReservedIpv6(ip) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::')
        return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd'))
        return true; // ULA
    if (normalized.startsWith('fe80'))
        return true; // link-local
    if (normalized.startsWith('::ffff:')) {
        const v4 = normalized.slice('::ffff:'.length);
        return isPrivateOrReservedIpv4(v4);
    }
    return false;
}
/**
 * Validates an external URL against SSRF risks (blocks non-HTTP(S) schemes, localhost, and private/metadata IPs).
 */
export function validatePublicHttpUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl.trim());
    }
    catch {
        return { valid: false, reason: 'Invalid URL format' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, reason: 'Only http and https URLs are permitted' };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname ||
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        hostname.endsWith('.internal')) {
        return { valid: false, reason: 'Local or internal hostnames are not permitted' };
    }
    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4 && isPrivateOrReservedIpv4(hostname)) {
        return { valid: false, reason: 'Private or reserved IPv4 addresses are not permitted' };
    }
    if (ipVersion === 6 && isPrivateOrReservedIpv6(hostname)) {
        return { valid: false, reason: 'Private or reserved IPv6 addresses are not permitted' };
    }
    return { valid: true, hostname: hostname.replace(/^www\./, '') };
}
//# sourceMappingURL=urlSecurity.js.map