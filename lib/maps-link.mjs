const mapsHosts = new Set(["www.google.com","google.com","maps.google.com","www.google.com.my","maps.google.com.my"]);

export function parseMapsLink(value) {
  if (typeof value!=="string"||value.length>2048) return null;
  const url=URL.parse(value.trim());
  if (!url||url.protocol!=="https:"||url.username||url.password||url.port) return null;
  const short=(url.hostname==="maps.app.goo.gl"&&/^\/[a-z0-9_-]+\/?$/i.test(url.pathname))
    ||(url.hostname==="goo.gl"&&/^\/maps\/[a-z0-9_-]+\/?$/i.test(url.pathname));
  if (short) return {url,short};
  if (!mapsHosts.has(url.hostname)) return null;
  if (!/^\/maps(?:\/|$)/.test(url.pathname)&&!(/^maps\./.test(url.hostname)&&url.pathname==="/")) return null;
  return {url,short:false};
}

function decodeSegment(value) {
  try { return decodeURIComponent(value.replace(/\+/g," ")).trim(); }
  catch { return ""; }
}

export function detailsFromMapsLink(url) {
  const pathName=url.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
  const query=(url.searchParams.get("query")||url.searchParams.get("q")||"").trim();
  const coordinates=/^(?:loc:)?\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/i;
  const name=(pathName ? decodeSegment(pathName) : query);
  if (!name||coordinates.test(name)||/^place_id:/i.test(name)) return {};
  const address=(url.searchParams.get("address")||"").trim();
  const details={name:name.slice(0,100)};
  if (address) details.address=address.slice(0,240);
  const pin=pathName&&url.pathname.match(/!8m2!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=!|\/|$)/);
  if (pin) {
    const lat=Number(pin[1]), lng=Number(pin[2]);
    if (Math.abs(lat)<=90&&Math.abs(lng)<=180) Object.assign(details,{lat,lng});
  }
  return details;
}
