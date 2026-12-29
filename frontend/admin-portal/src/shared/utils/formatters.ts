const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatDisplayDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const parts = DATE_FMT.formatToParts(parsed);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  if (!map.day || !map.month || !map.year || !map.hour || !map.minute) {
    return DATE_FMT.format(parsed);
  }
  return `${map.day} ${map.month} ${map.year}, ${map.hour}:${map.minute}`;
}

export function formatRoleLabel(role: string | null | undefined): string {
  if (!role) return 'Unknown';
  if (role === 'ROLE_ADMIN') return 'Admin';
  if (role === 'ROLE_USER') return 'User';
  return role.replace(/^ROLE_/, '').replace(/_/g, ' ');
}

export function shortenId(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatDuration(startIso: string | null | undefined, endIso?: string | null): string {
  if (!startIso) return '—';
  const start = new Date(startIso).getTime();
  if (Number.isNaN(start)) return '—';
  if (!endIso) return 'Ongoing';
  const end = new Date(endIso).getTime();
  if (Number.isNaN(end) || end < start) return '—';
  const totalSeconds = Math.floor((end - start) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}
