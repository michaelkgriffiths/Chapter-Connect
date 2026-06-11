import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { MapPin, Navigation, Trash2, ExternalLink, Loader2, Clock } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

const LOCATION_EXPIRY_MS = 6 * 60 * 60 * 1000;

function getTimeRemaining(timestamp: number): string {
  const elapsed = Date.now() - timestamp;
  const remaining = LOCATION_EXPIRY_MS - elapsed;
  if (remaining <= 0) return "Expiring soon";
  const hours = Math.floor(remaining / (60 * 60 * 1000));
  const minutes = Math.floor((remaining % (60 * 60 * 1000)) / (60 * 1000));
  if (hours > 0) return `${hours}h ${minutes}m remaining`;
  return `${minutes}m remaining`;
}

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

interface LocationSharingProps {
  locations: LocationPin[];
  userId: string;
  onShareLocation: (latitude: number, longitude: number, label?: string) => void;
  onRemoveLocation: () => void;
  isConnected: boolean;
}

export function LocationSharing({
  locations,
  userId,
  onShareLocation,
  onRemoveLocation,
  isConnected,
}: LocationSharingProps) {
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  
  const [, setTick] = useState(0);
  
  useEffect(() => {
    if (locations.length === 0) return;
    const interval = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(interval);
  }, [locations.length]);
  
  const myLocation = locations.find((loc) => loc.userId === userId);

  const handleShareLocation = () => {
    setIsGettingLocation(true);
    setLocationError(null);

    if (!navigator.geolocation) {
      setLocationError("Geolocation is not supported by your browser");
      setIsGettingLocation(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        onShareLocation(
          position.coords.latitude,
          position.coords.longitude,
          undefined
        );
        setIsGettingLocation(false);
      },
      (error) => {
        setLocationError(
          error.code === 1
            ? "Location access denied. Please enable location permissions."
            : "Unable to get your location. Please try again."
        );
        setIsGettingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const openInMaps = (lat: number, lng: number, locationLabel?: string) => {
    const query = locationLabel ? encodeURIComponent(locationLabel) : `${lat},${lng}`;
    window.open(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, "_blank");
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-primary" />
          <CardTitle className="text-lg font-display">Location Sharing</CardTitle>
        </div>
        <CardDescription>
          Drop a pin to share your location. Pins automatically expire after 6 hours.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {myLocation ? (
          <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-primary/10 border border-primary/20">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" />
                <p className="text-sm font-medium">Your current location is shared</p>
              </div>
              <div className="flex items-center gap-1 ml-6 text-xs text-muted-foreground">
                <Clock className="w-3 h-3" />
                <span>{getTimeRemaining(myLocation.timestamp)}</span>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onRemoveLocation}
              data-testid="button-remove-location"
            >
              <Trash2 className="w-4 h-4 mr-1" />
              Remove
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              onClick={handleShareLocation}
              disabled={!isConnected || isGettingLocation}
              className="w-full"
              data-testid="button-share-location"
            >
              {isGettingLocation ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Getting your location...
                </>
              ) : (
                <>
                  <Navigation className="w-4 h-4 mr-2" />
                  Share My Current Location
                </>
              )}
            </Button>
            {locationError && (
              <p className="text-sm text-destructive">{locationError}</p>
            )}
          </div>
        )}

        {locations.length > 0 && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">Shared Locations</span>
              <Badge variant="secondary">{locations.length}</Badge>
            </div>
            <ScrollArea className="h-48">
              <div className="space-y-2">
                {locations.map((loc) => (
                  <div
                    key={loc.id}
                    data-testid={`location-pin-${loc.id}`}
                    className={`flex items-center justify-between gap-2 p-3 rounded-lg border ${
                      loc.userId === userId
                        ? "bg-primary/5 border-primary/20"
                        : "bg-muted/50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin className={`w-4 h-4 flex-shrink-0 ${
                        loc.userId === userId ? "text-primary" : "text-muted-foreground"
                      }`} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {loc.userName}
                          {loc.userId === userId && (
                            <span className="text-xs text-muted-foreground ml-1">(you)</span>
                          )}
                        </p>
                        {loc.label && (
                          <p className="text-xs text-muted-foreground truncate">{loc.label}</p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {formatDistanceToNow(loc.timestamp, { addSuffix: true })} · {getTimeRemaining(loc.timestamp)}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openInMaps(loc.latitude, loc.longitude, loc.label)}
                      data-testid={`button-view-map-${loc.id}`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </>
        )}

        {locations.length === 0 && (
          <div className="text-center py-6 text-muted-foreground">
            <MapPin className="w-10 h-10 mx-auto opacity-30 mb-2" />
            <p className="text-sm">No locations shared yet</p>
            <p className="text-xs opacity-70">Be the first to drop a pin!</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
