import { useDistrict } from "@/contexts/DistrictContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2 } from "lucide-react";

export function DistrictSelector() {
  const { districts, currentDistrict, setCurrentDistrictId, isLoading } = useDistrict();

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
        <Building2 className="h-4 w-4" />
        <span>Loading districts...</span>
      </div>
    );
  }

  if (districts.length === 0) {
    return null;
  }

  if (districts.length === 1) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm font-medium">
        <Building2 className="h-4 w-4 text-primary" />
        <span>{districts[0].name}</span>
      </div>
    );
  }

  return (
    <Select
      value={currentDistrict?.id?.toString() || ""}
      onValueChange={(value) => setCurrentDistrictId(parseInt(value, 10))}
    >
      <SelectTrigger
        className="w-[200px] gap-2"
        data-testid="select-district"
      >
        <Building2 className="h-4 w-4 text-primary" />
        <SelectValue placeholder="Select district" />
      </SelectTrigger>
      <SelectContent>
        {districts.map((district) => (
          <SelectItem
            key={district.id}
            value={district.id.toString()}
            data-testid={`option-district-${district.id}`}
          >
            {district.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
