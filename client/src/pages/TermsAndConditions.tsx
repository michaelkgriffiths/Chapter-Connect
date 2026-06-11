import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export default function TermsAndConditions() {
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
            <h1 className="text-2xl font-bold mb-1" data-testid="text-terms-title">Terms and Conditions</h1>
            <p className="text-muted-foreground text-sm mb-6">Last updated: February 13, 2026</p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Agreement to Terms</h2>
            <p>
              By accessing or using Kappa Sigma Bayou District Chapter-Connect at kappasigmalouisiana.com 
              ("the Portal"), you agree to be bound by these Terms and Conditions. If you do not agree 
              with any part of these terms, you must not use the Portal.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Eligibility</h2>
            <p>
              Access to Kappa Sigma Bayou District Chapter-Connect is restricted to authorized members, 
              officers, volunteers, and administrators of the Kappa Sigma Fraternity who have been granted 
              credentials by district leadership. Unauthorized access is prohibited.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">User Accounts</h2>
            <p>
              To use the Portal, you must authenticate using your authorized email address. You are 
              responsible for:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Maintaining the confidentiality of your login credentials</li>
              <li>All activities that occur under your account</li>
              <li>Notifying district leadership immediately of any unauthorized use of your account</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Permitted Use</h2>
            <p>
              Kappa Sigma Bayou District Chapter-Connect is provided solely for managing fraternity 
              district and chapter operations. You may use the Portal to:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>View and manage chapter rosters, events, and announcements</li>
              <li>Communicate with officers and members through portal messaging</li>
              <li>Track event attendance and manage calendars</li>
              <li>Access training materials and fraternity resources</li>
              <li>Participate in chapter voting and organizational activities</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Intellectual Property</h2>
            <p>
              All content, features, and functionality of Kappa Sigma Bayou District Chapter-Connect — 
              including design, text, graphics, and software — are owned by or licensed to the organization 
              and are protected by applicable intellectual property laws. You may not reproduce, distribute, 
              or create derivative works from any portal content without prior written authorization.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">User-Provided Content</h2>
            <p>
              By submitting information to the Portal (including but not limited to roster data, messages, 
              announcements, and event details), you represent that:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>The information you provide is accurate and complete</li>
              <li>You have the right to submit such information</li>
              <li>The content does not violate any applicable law or regulation</li>
            </ul>

            <h2 className="text-lg font-semibold mt-6 mb-2">Privacy</h2>
            <p>
              Your use of Kappa Sigma Bayou District Chapter-Connect is also governed by our{" "}
              <a href="/privacy" className="text-primary underline">Privacy Policy</a>, which describes 
              how we collect, use, and protect your information. All contact information is provided by 
              our users and is never shared with any third party.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Disclaimer of Warranties</h2>
            <p>
              Kappa Sigma Bayou District Chapter-Connect is provided on an "as is" and "as available" 
              basis without warranties of any kind, either express or implied. We do not guarantee that 
              the Portal will be uninterrupted, error-free, or free of harmful components.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Limitation of Liability</h2>
            <p>
              To the fullest extent permitted by law, Kappa Sigma Bayou District Chapter-Connect and its 
              administrators shall not be liable for any indirect, incidental, special, consequential, or 
              punitive damages arising out of or related to your use of the Portal, including but not 
              limited to loss of data, loss of revenue, or interruption of service.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Termination</h2>
            <p>
              We reserve the right to suspend or terminate your access to Kappa Sigma Bayou District 
              Chapter-Connect at any time, with or without cause, and with or without notice. Upon 
              termination, your right to use the Portal ceases immediately.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Governing Law</h2>
            <p>
              These Terms and Conditions shall be governed by and construed in accordance with the laws 
              of the State of Louisiana, without regard to its conflict of law provisions.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Changes to These Terms</h2>
            <p>
              We reserve the right to modify these Terms and Conditions at any time. Changes will be 
              effective immediately upon posting to this page. Your continued use of Kappa Sigma Bayou 
              District Chapter-Connect after any changes constitutes acceptance of the revised terms.
            </p>

            <h2 className="text-lg font-semibold mt-6 mb-2">Contact</h2>
            <p>
              If you have any questions about these Terms and Conditions, please contact your district 
              leadership through the portal's communication features.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
