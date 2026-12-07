const photon = "https://photon.komoot.io";

function normalize(value) {
  return String(value??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

function streetAddress(properties) {
  const street = properties.street || (properties.type==="street" ? properties.name : "");
  if (!street) return "";
  const streetLine = [properties.housenumber,street].filter(Boolean).join(" ");
  const town = properties.city||properties.locality||properties.town||properties.village;
  const townLine = [properties.postcode,town].filter(Boolean).join(" ");
  return [...new Set([streetLine,properties.district,townLine,properties.state].filter(Boolean))]
    .join(", ").slice(0,240);
}

export function pickSpotAddress(features,details) {
  if (!Array.isArray(features)) return "";
  const requested=normalize(details.name);
  const candidates=new Set();
  for (const feature of features) {
    const properties=feature?.properties;
    if (!properties) continue;
    if (details.lat===undefined) {
      const name=normalize(properties.name);
      const city=normalize(properties.city);
      if (!name||!["MY",""].includes(String(properties.countrycode??"").toUpperCase())) continue;
      const namedMatch=requested===name||(city&&requested===name+" "+city);
      const singleFoodMatch=features.length===1&&city&&requested.endsWith(" "+city)
        &&["restaurant","fast_food","cafe","food_court"].includes(properties.osm_value);
      if (!namedMatch&&!singleFoodMatch) continue;
    }
    const address=streetAddress(properties);
    if (address && details.lat!==undefined) return address;
    if (address) candidates.add(address);
  }
  return candidates.size===1 ? candidates.values().next().value : "";
}

export async function lookupSpotAddress(details) {
  const hasPin=details.lat!==undefined&&details.lng!==undefined;
  const url=new URL(hasPin?"/reverse":"/api/",photon);
  if (hasPin) {
    url.search=new URLSearchParams({lat:String(details.lat),lon:String(details.lng),radius:"0.2",limit:"5"});
  } else {
    url.search=new URLSearchParams({q:details.name,countrycode:"MY",limit:"5"});
  }
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(4500),next:{revalidate:86400}});
    if (!response.ok) return "";
    const payload=await response.json();
    return pickSpotAddress(payload.features,details);
  } catch {
    return "";
  }
}
