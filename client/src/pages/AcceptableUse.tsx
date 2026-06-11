import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export default function AcceptableUse() {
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
            <h1 className="text-2xl font-bold mb-1" data-testid="text-acceptable-use-title">Acceptable Use Policy</h1>
            <p className="text-muted-foreground text-sm mb-6">Last updated: February 13, 2026</p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Purpose</h2>
            <p>
              This Acceptable Use Policy ("AUP") governs the use of Kappa Sigma Bayou District 
              Chapter-Connect at kappasigmalouisiana.com. All users are expected to use the portal responsibly and 
              in accordance with this policy.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Authorized Use</h2>
            <p>The portal is intended exclusively for:</p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Managing chapter and district operations for Kappa Sigma Bayou District Chapter-Connect</li>
              <li>Communicating with fraternity officers, members, and volunteers</li>
              <li>Coordinating events, calendars, and attendance tracking</li>
              <li>Managing officer assignments and volunteer activities</li>
              <li>Accessing training materials, job board postings, and fraternity resources</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">User Responsibilities</h2>
            <p>All users agree to:</p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Provide accurate and truthful information when entering data into the portal</li>
              <li>Keep their login credentials secure and not share them with unauthorized individuals</li>
              <li>Use the messaging and communication features respectfully and for legitimate fraternity business</li>
              <li>Respect the privacy of other members by not sharing portal data externally</li>
              <li>Report any security concerns or unauthorized access to district leadership immediately</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Prohibited Activities</h2>
            <p>Users must not:</p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Use the portal for any unlawful purpose or activity</li>
              <li>Share, export, or distribute member contact information outside of the fraternity</li>
              <li>Send harassing, threatening, or inappropriate messages through the portal</li>
              <li>Attempt to access data or features beyond their authorized role and permissions</li>
              <li>Upload malicious content, viruses, or harmful files</li>
              <li>Impersonate another user or officer</li>
              <li>Use the portal for commercial purposes unrelated to fraternity operations</li>
              <li>Attempt to circumvent security measures or access controls</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Data Handling</h2>
            <p>
              Users who have access to member data through their officer role are responsible for handling 
              that information with care. Contact information entered into the portal must not be used for 
              any purpose outside of official fraternity business. All data remains the property of Kappa 
              Sigma Fraternity and must not be shared with external parties.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Account Access</h2>
            <p>
              Access to the portal is granted based on your role within the fraternity. Your access level 
              determines which features and data you can view and manage. Access may be modified or revoked 
              at any time by district leadership or system administrators.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Enforcement</h2>
            <p>
              Violations of this Acceptable Use Policy may result in:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Temporary or permanent suspension of portal access</li>
              <li>Reporting to fraternity leadership for further disciplinary action</li>
              <li>Referral to appropriate authorities if the violation involves illegal activity</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Changes to This Policy</h2>
            <p>
              We reserve the right to update this Acceptable Use Policy at any time. Users will be 
              notified of significant changes through the portal. Continued use of the portal after 
              changes are posted constitutes acceptance of the updated policy.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Contact</h2>
            <p>
              If you have questions about this policy or need to report a violation, please contact 
              your district leadership through the portal's communication features.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
