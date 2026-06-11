import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Mail, Shield } from "lucide-react";

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<"contact" | "code">("contact");
  const [contact, setContact] = useState("");
  const [resolvedEmail, setResolvedEmail] = useState("");
  const [code, setCode] = useState("");

  const requestCodeMutation = useMutation({
    mutationFn: async (contact: string) => {
      const response = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact }),
        credentials: "include",
      });
      
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to send verification code");
      }
      
      return response.json() as Promise<{ message: string; email: string; fullEmail: string }>;
    },
    onSuccess: (data) => {
      setResolvedEmail(data.fullEmail);
      setStep("code");
      toast({
        title: "Code Sent",
        description: "A verification code has been sent to your email.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const verifyCodeMutation = useMutation({
    mutationFn: async ({ email, code }: { email: string; code: string }) => {
      const response = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
        credentials: "include",
      });
      
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to verify code");
      }
      
      return response.json();
    },
    onSuccess: async () => {
      // Clear the cache and force refetch the user data
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      await queryClient.refetchQueries({ queryKey: ["/api/auth/user"] });
      toast({
        title: "Welcome",
        description: "You have successfully logged in.",
      });
      // Use window.location for a full page refresh to ensure session is picked up
      window.location.href = "/";
    },
    onError: (error: Error) => {
      toast({
        title: "Verification Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleRequestCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim()) {
      toast({
        title: "Error",
        description: "Please enter your email address.",
        variant: "destructive",
      });
      return;
    }
    requestCodeMutation.mutate(contact.trim());
  };

  const handleVerifyCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || code.length !== 6) {
      toast({
        title: "Error",
        description: "Please enter the 6-digit verification code.",
        variant: "destructive",
      });
      return;
    }
    verifyCodeMutation.mutate({ email: resolvedEmail, code: code.trim() });
  };

  const handleBackToContact = () => {
    setStep("contact");
    setCode("");
    setResolvedEmail("");
  };

  const handleContactChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setContact(e.target.value);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-primary rounded-full mb-4">
            <Shield className="w-8 h-8 text-primary-foreground" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">Welcome to the Chapter Connect Portal</h1>
          <p className="text-muted-foreground mt-1">Kappa Sigma Fraternity</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{step === "contact" ? "Sign In" : "Enter Verification Code"}</CardTitle>
            <CardDescription>
              {step === "contact" 
                ? "Enter your email address to receive a verification code."
                : `We sent a 6-digit code to your email. It expires in 10 minutes.`
              }
            </CardDescription>
          </CardHeader>
          <CardContent>
            {step === "contact" ? (
              <form onSubmit={handleRequestCode} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="contact">Email Address</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="contact"
                      type="email"
                      placeholder="you@example.com"
                      value={contact}
                      onChange={handleContactChange}
                      className="pl-10"
                      disabled={requestCodeMutation.isPending}
                      data-testid="input-email"
                    />
                  </div>
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={requestCodeMutation.isPending}
                  data-testid="button-request-code"
                >
                  {requestCodeMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Sending Code...
                    </>
                  ) : (
                    "Send Verification Code"
                  )}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyCode} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="code">Verification Code</Label>
                  <Input
                    id="code"
                    type="text"
                    placeholder="000000"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    maxLength={6}
                    className="text-center text-2xl tracking-[0.5em] font-mono"
                    disabled={verifyCodeMutation.isPending}
                    data-testid="input-verification-code"
                    autoFocus
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={verifyCodeMutation.isPending || code.length !== 6}
                    data-testid="button-verify-code"
                  >
                    {verifyCodeMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      "Verify & Sign In"
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleBackToContact}
                    disabled={verifyCodeMutation.isPending}
                    data-testid="button-back-to-email"
                  >
                    Use a different email
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => requestCodeMutation.mutate(contact.trim())}
                    disabled={requestCodeMutation.isPending}
                    data-testid="button-resend-code"
                  >
                    {requestCodeMutation.isPending ? "Sending..." : "Resend Code"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-sm text-muted-foreground mt-6">
          Only registered officers can sign in. Contact your chapter or district leadership for access.
        </p>
      </div>
    </div>
  );
}
