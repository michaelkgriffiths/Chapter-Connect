import { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { MapPin, Users, Navigation, Car, Footprints } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";

interface LocationPin {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  latitude: number;
  longitude: number;
  label?: string;
  timestamp: number;
}

interface LocationMapProps {
  locations: LocationPin[];
  userId: string;
}

const defaultIcon = L.icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const userIcon = L.icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

function MapBoundsUpdater({ locations }: { locations: LocationPin[] }) {
  const map = useMap();

  useEffect(() => {
    if (locations.length > 0) {
      const bounds = L.latLngBounds(
        locations.map((loc) => [loc.latitude, loc.longitude])
      );
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
    }
  }, [locations, map]);

  return null;
}

export function LocationMap({ locations, userId }: LocationMapProps) {
  const center = useMemo(() => {
    if (locations.length === 0) {
      return [29.7604, -95.3698] as [number, number];
    }
    const avgLat = locations.reduce((sum, loc) => sum + loc.latitude, 0) / locations.length;
    const avgLng = locations.reduce((sum, loc) => sum + loc.longitude, 0) / locations.length;
    return [avgLat, avgLng] as [number, number];
  }, [locations]);

  if (locations.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-display">Member Locations</CardTitle>
          </div>
          <CardDescription>See where chapter members are located</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground border-2 border-dashed rounded-lg">
            <MapPin className="w-12 h-12 opacity-30 mb-3" />
            <p className="text-sm">No locations shared yet</p>
            <p className="text-xs opacity-70">Locations will appear here when members share them</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-display">Member Locations</CardTitle>
          </div>
          <Badge variant="outline" className="gap-1">
            <Users className="w-3 h-3" />
            {locations.length} {locations.length === 1 ? "location" : "locations"}
          </Badge>
        </div>
        <CardDescription>See where chapter members are located</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-80 rounded-lg overflow-hidden border">
          <MapContainer
            center={center}
            zoom={10}
            className="h-full w-full"
            scrollWheelZoom={true}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapBoundsUpdater locations={locations} />
            {locations.map((loc) => (
              <Marker
                key={loc.id}
                position={[loc.latitude, loc.longitude]}
                icon={loc.userId === userId ? userIcon : defaultIcon}
              >
                <Popup>
                  <div className="text-sm min-w-[160px]">
                    <p className="font-semibold">
                      {loc.userName}
                      {loc.userId === userId && " (You)"}
                    </p>
                    {loc.label && <p className="text-muted-foreground">{loc.label}</p>}
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatDistanceToNow(loc.timestamp, { addSuffix: true })}
                    </p>
                    {loc.userId !== userId && (
                      <div className="flex flex-col gap-1.5 mt-3 pt-2 border-t">
                        <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                          <Navigation className="w-3 h-3" /> Get Directions
                        </p>
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 h-7 text-xs"
                            onClick={() => {
                              window.open(
                                `https://www.google.com/maps/dir/?api=1&destination=${loc.latitude},${loc.longitude}&travelmode=driving`,
                                "_blank"
                              );
                            }}
                            data-testid={`button-directions-driving-${loc.id}`}
                          >
                            <Car className="w-3 h-3 mr-1" /> Drive
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 h-7 text-xs"
                            onClick={() => {
                              window.open(
                                `https://www.google.com/maps/dir/?api=1&destination=${loc.latitude},${loc.longitude}&travelmode=walking`,
                                "_blank"
                              );
                            }}
                            data-testid={`button-directions-walking-${loc.id}`}
                          >
                            <Footprints className="w-3 h-3 mr-1" /> Walk
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>
      </CardContent>
    </Card>
  );
}
