const googlePlaces = "https://places.googleapis.com";

const normalize = (value) => String(value??"").normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu," ").trim();

export function matchingPhoto(places,spot) {
  const name=normalize(spot.name);
  const address=normalize(spot.address);
  const postcode=spot.address.match(/\b\d{5}\b/)?.[0];
  const matches=places.filter(place=>{
    const googleName=normalize(place.displayName?.text);
    const googleAddress=normalize(place.formattedAddress);
    if (!name||name!==googleName) return false;
    if (Number.isFinite(spot.lat)&&Number.isFinite(spot.lng)) {
      return Math.abs(spot.lat-place.location?.latitude)<0.003&&Math.abs(spot.lng-place.location?.longitude)<0.003;
    }
    if (postcode&&!googleAddress.split(" ").includes(postcode)) return false;
    const words=address.split(" ").filter(word=>word.length>2&&!/^\d+$/.test(word));
    return address===googleAddress||words.filter(word=>googleAddress.split(" ").includes(word)).length>=Math.min(2,words.length||3);
  });
  return matches.length===1 ? matches[0].photos?.[0] : null;
}

function safeHttps(value) {
  const url=typeof value==="string"&&URL.parse(value);
  return url&&url.protocol==="https:"&&!url.username&&!url.password ? url : null;
}

export async function findGooglePhoto(spot,key) {
  const signal=AbortSignal.timeout(8000);
  const textQuery=spot.name+", "+spot.address;
  const search=await fetch(googlePlaces+"/v1/places:searchText",{
    method:"POST",cache:"no-store",redirect:"error",signal,
    headers:{"Content-Type":"application/json","X-Goog-Api-Key":key,"X-Goog-FieldMask":"places.displayName,places.formattedAddress,places.location,places.photos"},
    body:JSON.stringify({textQuery,regionCode:"MY",pageSize:4})
  });
  if (!search.ok) throw Error("Places lookup failed.");
  const {places=[]}=await search.json();
  const photo=matchingPhoto(places,spot);
  if (!photo||!/^places\/[\w-]+\/photos\/[\w-]+$/.test(photo.name??"")) return null;

  const media=await fetch(googlePlaces+"/v1/"+photo.name+"/media?maxWidthPx=760&maxHeightPx=540&skipHttpRedirect=true",{
    cache:"no-store",redirect:"error",signal,headers:{"X-Goog-Api-Key":key}
  });
  if (!media.ok) throw Error("Places photo failed.");
  const uri=safeHttps((await media.json()).photoUri);
  if (!uri||!uri.hostname.endsWith(".googleusercontent.com")) throw Error("Invalid Places photo URL.");

  const authors=(photo.authorAttributions??[]).filter(author=>author.displayName).map(author=>({
    name:author.displayName,url:safeHttps(author.uri)?.href
  }));
  return {url:uri.href,authors};
}
