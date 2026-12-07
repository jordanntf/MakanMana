export const diets = ["JAKIM Certified", "Muslim-Owned", "Pork-Free / Alcohol-Free", "Vegetarian", "Beef-Free", "Vegan"];
export const venues = ["Hawker Centre / Medan Selera", "Kopitiam", "Restaurant", "Cafe", "Roadside Stall"];
export const waits = ["No queue", "5–15 min", "15–30 min", "30+ min"];
export const stopsLimit = 4;

export function directions(stops, origin) {
  if (!stops.length) return null;
  const points = stops.map(({lat,lng,name,address}) =>
    Number.isFinite(lat)&&Number.isFinite(lng) ? lat+","+lng : [name,address].filter(Boolean).join(", ")
  );
  const query = new URLSearchParams({api:"1", destination:points.at(-1), travelmode:"driving"});
  if (origin) query.set("origin", origin.lat + "," + origin.lng);
  if (points.length > 1) query.set("waypoints", points.slice(0,-1).join("|"));
  return "https://www.google.com/maps/dir/?" + query;
}
