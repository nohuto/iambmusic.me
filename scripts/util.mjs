export function toIsoTimestamp(value) {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function isIsoTimestamp(value) {
  return typeof value === 'string' && toIsoTimestamp(value) === value;
}

export async function fetchJson(label, url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new Error(`${label}: network request failed`, { cause: error });
  }
  if (!response.ok)
    throw new Error(`${label}: request rejected with HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${label}: response was not valid JSON`, { cause: error });
  }
}
