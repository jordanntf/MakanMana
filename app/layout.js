import "./style.css";
import "leaflet/dist/leaflet.css";

export const metadata = {
  title: "MakanMana | Find your next makan stop",
  description: "Discover Malaysian food spots, check the queue, and share your next makan trail.",
  appleWebApp: {capable:true,title:"MakanMana"},
  icons: {icon:"/logo.jpg"}
};
export const viewport = {themeColor:"#fff6eb"};

export default function Layout({children}) {
  return <html lang="en-MY"><body>{children}</body></html>;
}
