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

export function pickSpotDetails(features,details) {
  if (!Array.isArray(features)) return {};
  const requested=normalize(details.name);
  const hasPin=details.lat!==undefined;
  const addresses=new Set();
  const matches=[];
  for (const feature of features) {
    const properties=feature?.properties;
    if (!properties) continue;
    if (!hasPin&&!["MY",""].includes(String(properties.countrycode??"").toUpperCase())) continue;
    const name=normalize(properties.name);
    const city=normalize(properties.city);
    const namedMatch=name&&(requested===name||(city&&requested===name+" "+city));
    const singleFoodMatch=!hasPin&&features.length===1&&city&&requested.endsWith(" "+city)
      &&["restaurant","fast_food","cafe","food_court"].includes(properties.osm_value);
    if (namedMatch||singleFoodMatch) matches.push(properties);
    if (!hasPin&&!namedMatch&&!singleFoodMatch) continue;
    const address=streetAddress(properties);
    if (address) addresses.add(address);
  }
  return {
    address:hasPin||addresses.size===1 ? addresses.values().next().value : undefined,
    venue:matches.length===1 ? matches[0] : undefined
  };
}

function cleanHours(hours) {
  return typeof hours==="string"&&hours.trim().length<=240 ? hours.trim() : "";
}

async function lookupHours(venue) {
  const embedded=cleanHours(venue?.extra?.opening_hours);
  if (embedded) return embedded;
  const type={N:"node",W:"way",R:"relation"}[venue?.osm_type];
  const id=venue?.osm_id;
  if (!type||!Number.isSafeInteger(id)||id<=0) return "";
  try {
    const response=await fetch("https://api.openstreetmap.org/api/0.6/"+type+"/"+id+".json",{
      signal:AbortSignal.timeout(3000),next:{revalidate:86400},
      headers:{"User-Agent":"MakanMana (https://makanmana-nine.vercel.app)"}
    });
    if (!response.ok) return "";
    const payload=await response.json();
    return cleanHours(payload.elements?.find(element=>element.id===id&&element.type===type)?.tags?.opening_hours);
  } catch {
    return "";
  }
}

async function photonFeatures(path,params) {
  const url=new URL(path,photon);
  url.search=new URLSearchParams(params);
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(4500),next:{revalidate:86400}});
    if (!response.ok) return [];
    const payload=await response.json();
    return Array.isArray(payload.features) ? payload.features : [];
  } catch {
    return [];
  }
}

export async function lookupSpotDetails(details) {
  const query={q:details.name,countrycode:"MY",limit:"5"};
  if (details.lat===undefined||details.lng===undefined) {
    const {address,venue}=pickSpotDetails(await photonFeatures("/api/",query),details);
    return {address,openingHours:await lookupHours(venue)};
  }
  const location={lat:String(details.lat),lon:String(details.lng)};
  const nearest=pickSpotDetails(await photonFeatures("/reverse",{...location,radius:"0.2",limit:"5"}),details);
  if (nearest.venue) return {address:nearest.address,openingHours:await lookupHours(nearest.venue)};
  const nearby=await photonFeatures("/api/",{...query,...location,zoom:"15"});
  const localMatches=nearby.filter(feature=>{
    const [lon,lat]=feature?.geometry?.coordinates??[];
    return Math.abs(lat-details.lat)<0.005&&Math.abs(lon-details.lng)<0.005;
  });
  const named=pickSpotDetails(localMatches,{name:details.name});
  return {address:named.address||nearest.address,openingHours:await lookupHours(named.venue)};
}
