import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-4 py-8">
        <Button
          variant="ghost"
          size="sm"
          className="mb-4"
          onClick={() => window.history.back()}
          data-testid="button-back"
        >
          <ArrowLeft className="w-4 h-4 mr-1" />
          Back
        </Button>

        <Card>
          <CardContent className="pt-6 prose prose-sm dark:prose-invert max-w-none">
            <h1 className="text-2xl font-bold mb-1" data-testid="text-privacy-title">Privacy Policy</h1>
            <p className="text-muted-foreground text-sm mb-6">Last updated: February 13, 2026</p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Introduction</h2>
            <p>
              Kappa Sigma Bayou District Chapter-Connect ("we," "our," or "the Portal") is committed to protecting 
              the privacy of our members and users. This Privacy Policy explains how we collect, use, and 
              safeguard your information when you use our portal at kappasigmalouisiana.com.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Information We Collect</h2>
            <p>
              All contact information stored in this portal — including names, email addresses, and phone 
              numbers — is provided directly by our authorized users, chapter officers, and district 
              administrators. We do not collect information from any third-party sources.
            </p>
            <p>The types of information that may be stored include:</p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Name</li>
              <li>Email address</li>
              <li>Phone number</li>
              <li>Chapter and district affiliation</li>
              <li>Officer position and role information</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">How We Use Your Information</h2>
            <p>
              Your information is used solely for the internal operations of Kappa Sigma Bayou District 
              Chapter-Connect, including:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Managing chapter rosters and officer assignments</li>
              <li>Facilitating communication between officers and members</li>
              <li>Coordinating events and calendar activities</li>
              <li>Tracking event attendance</li>
              <li>Managing volunteer and commission activities</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Information Sharing</h2>
            <p className="font-medium">
              We do not share, sell, rent, or distribute your personal information to any third party, 
              under any circumstances. Your contact information remains strictly within Kappa Sigma Bayou 
              District Chapter-Connect and is accessible only to authorized officers and administrators 
              within our organization.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Data Security</h2>
            <p>
              We implement reasonable security measures to protect your personal information from 
              unauthorized access, alteration, disclosure, or destruction. Access to member data is 
              restricted to authorized officers based on their role and position within the fraternity 
              hierarchy.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Data Retention</h2>
            <p>
              We retain your information for as long as it is needed for the purposes described in this 
              policy, or as required to fulfill our obligations to the fraternity. Users and administrators 
              may request removal of their data by contacting the district leadership.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Your Rights</h2>
            <p>As a user of this portal, you have the right to:</p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Access the personal information we hold about you</li>
              <li>Request correction of inaccurate information</li>
              <li>Request deletion of your information</li>
              <li>Know how your information is being used</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Changes to This Policy</h2>
            <p>
              We may update this Privacy Policy from time to time. Any changes will be reflected on this 
              page with an updated revision date. Continued use of the portal after changes constitutes 
              acceptance of the updated policy.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Contact</h2>
            <p>
              If you have any questions about this Privacy Policy or how your data is handled, please 
              contact your district leadership through the portal's communication features.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
