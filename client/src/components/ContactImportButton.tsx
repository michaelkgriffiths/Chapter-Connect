import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useBulkCreateMembers } from "@/hooks/use-members";
import { Smartphone, Check, AlertCircle } from "lucide-react";

interface ContactImportButtonProps {
  chapterId: number;
}

interface ParsedContact {
  name: string;
  email: string;
  phone: string;
}

declare global {
  interface ContactsManager {
    select: (properties: string[], options?: { multiple?: boolean }) => Promise<ContactInfo[]>;
    getProperties: () => Promise<string[]>;
  }

  interface ContactInfo {
    name?: string[];
    email?: string[];
    tel?: string[];
  }

  interface Navigator {
    contacts?: ContactsManager;
  }
}

export function ContactImportButton({ chapterId }: ContactImportButtonProps) {
  const [open, setOpen] = useState(false);
  const [contacts, setContacts] = useState<ParsedContact[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { mutateAsync: bulkCreate, isPending } = useBulkCreateMembers(chapterId);
  const { toast } = useToast();

  const isContactPickerSupported = typeof navigator !== "undefined" && "contacts" in navigator;

  const handlePickContacts = async () => {
    setError(null);
    
    if (!navigator.contacts) {
      setError("Contact Picker is not supported on this device. Try using a mobile device.");
      return;
    }

    try {
      const props = await navigator.contacts.getProperties();
      const selectedContacts = await navigator.contacts.select(
        props.filter(p => ["name", "email", "tel"].includes(p)),
        { multiple: true }
      );

      if (selectedContacts.length === 0) {
        return;
      }

      const parsed: ParsedContact[] = selectedContacts.map(contact => ({
        name: contact.name?.[0] || "Unknown",
        email: contact.email?.[0] || "",
        phone: contact.tel?.[0] || "",
      })).filter(c => c.name !== "Unknown" || c.email || c.phone);

      if (parsed.length > 0) {
        setContacts(parsed);
        setOpen(true);
      }
    } catch (err: any) {
      if (err.name !== "InvalidStateError" && err.name !== "NotAllowedError") {
        setError("Failed to access contacts. Please try again.");
      }
    }
  };

  const handleImport = async () => {
    try {
      const membersToImport = contacts.map(c => ({
        name: c.name,
        email: c.email || null,
        phone: c.phone || null,
        memberType: "pnm" as const,
        status: null,
      }));

      const result = await bulkCreate({ members: membersToImport });
      
      toast({
        title: "Import successful",
        description: `Added ${result.created} new, updated ${result.updated} existing PNMs from your contacts`,
      });

      setContacts([]);
      setOpen(false);
    } catch (e) {
      toast({
        title: "Import failed",
        description: "Failed to import contacts. Please try again.",
        variant: "destructive",
      });
    }
  };

  if (!isContactPickerSupported) {
    return null;
  }

  return (
    <>
      <Button 
        variant="outline" 
        size="sm" 
        onClick={handlePickContacts}
        data-testid="button-import-contacts"
      >
        <Smartphone className="w-4 h-4 mr-2" />
        Add from Contacts
      </Button>

      {error && (
        <div className="flex items-center gap-2 text-destructive text-sm mt-2">
          <AlertCircle className="w-4 h-4" />
          {error}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="w-5 h-5" />
              Import Contacts as PNMs
            </DialogTitle>
          </DialogHeader>

          <div className="flex items-center gap-2 mb-4">
            <Badge variant="secondary">{contacts.length} contacts selected</Badge>
            <Badge>PNMs</Badge>
          </div>

          <ScrollArea className="flex-1 border rounded-md max-h-[300px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Phone</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contacts.map((contact, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="font-medium">{contact.name}</TableCell>
                    <TableCell className="text-muted-foreground">{contact.email || "-"}</TableCell>
                    <TableCell className="text-muted-foreground">{contact.phone || "-"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>

          <Button onClick={handleImport} disabled={isPending} className="w-full mt-4" data-testid="button-confirm-contact-import">
            <Check className="w-4 h-4 mr-2" />
            {isPending ? "Importing..." : `Add ${contacts.length} PNMs`}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
