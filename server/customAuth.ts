import { Express, RequestHandler } from "express";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { z } from "zod";
import { storage } from "./storage";
import sgMail from "@sendgrid/mail";

// System Administrator emails - have full access to all levels
const SYSTEM_ADMIN_EMAILS = [
  "michaelkgriffiths@gmail.com",
  "isaac.lipscomb@hq.kappasigma.org",
];

export function isSystemAdmin(emailOrUser: string | null | undefined | Record<string, any>): boolean {
  if (!emailOrUser) return false;
  if (typeof emailOrUser === "object") {
    if (emailOrUser.isSystemAdmin === true) return true;
    const email = emailOrUser.email || emailOrUser.officerEmail;
    if (!email) return false;
    return SYSTEM_ADMIN_EMAILS.some(admin => admin.toLowerCase() === email.toLowerCase());
  }
  return SYSTEM_ADMIN_EMAILS.some(admin => admin.toLowerCase() === emailOrUser.toLowerCase());
}

export function canAccessSettings(user: any): boolean {
  if (!user) return false;
  
  // DGMs always have access (check primary role and additional roles)
  if (user.officerRole === "DGM" || (user.allRoles && user.allRoles.includes("DGM"))) return true;
  
  // System admins always have access
  if (isSystemAdmin(user)) return true;
  
  // Officers with explicit canAccessSettings permission
  if (user.canAccessSettings === true) return true;
  
  return false;
}

const requestCodeSchema = z.object({
  contact: z.string().min(1, "Email is required"),
});

const verifyCodeSchema = z.object({
  email: z.string().email(),
  code: z.string().length(6, "Code must be 6 digits"),
});

function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000;
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: sessionTtl,
    },
  });
}

// Replit SendGrid connector - fetches credentials automatically
async function getSendGridCredentials(): Promise<{ apiKey: string; fromEmail: string } | null> {
  try {
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? 'repl ' + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
      ? 'depl ' + process.env.WEB_REPL_RENEWAL
      : null;

    if (hostname && xReplitToken) {
      const res = await fetch(
        'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=sendgrid',
        {
          headers: {
            'Accept': 'application/json',
            'X_REPLIT_TOKEN': xReplitToken
          }
        }
      );
      const data = await res.json();
      const connectionSettings = data.items?.[0];
      if (connectionSettings?.settings?.api_key && connectionSettings?.settings?.from_email) {
        return {
          apiKey: connectionSettings.settings.api_key,
          fromEmail: connectionSettings.settings.from_email
        };
      }
    }
  } catch (err) {
    console.log('[Auth] Replit connector not available, falling back to env vars');
  }

  const apiKey = process.env.SENDGRID_API_KEY;
  if (apiKey) {
    return {
      apiKey,
      fromEmail: process.env.SENDGRID_FROM_EMAIL || "noreply@kappasigmalouisiana.com"
    };
  }
  return null;
}

async function sendVerificationEmail(email: string, code: string, name: string): Promise<boolean> {
  console.log(`[Auth] Verification code for ${email}: ${code}`);

  const credentials = await getSendGridCredentials();
  if (!credentials) {
    console.log(`[Auth] SendGrid not configured, code logged above.`);
    return true;
  }

  console.log(`[Auth] SendGrid config - From: ${credentials.fromEmail}`);
  sgMail.setApiKey(credentials.apiKey);

  try {
    console.log(`[Auth] Attempting to send email to ${email}...`);
    await sgMail.send({
      to: email,
      from: {
        email: credentials.fromEmail,
        name: process.env.SENDGRID_FROM_NAME || "Kappa Sigma Portal",
      },
      replyTo: "michaelkgriffiths@gmail.com",
      subject: "Kappa Sigma Portal - Your Verification Code",
      text: `Hi ${name},

You requested a verification code to sign in to the Kappa Sigma Portal.

Your verification code is: ${code}

This code will expire in 10 minutes.

If you did not request this code, you can safely ignore this email. Someone may have entered your email address by mistake.

A.E.K.D.B.
Kappa Sigma Fraternity
`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="margin: 0; padding: 0; background-color: #f4f4f4; font-family: Arial, Helvetica, sans-serif;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f4f4;">
            <tr>
              <td align="center" style="padding: 40px 20px;">
                <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                  <!-- Header -->
                  <tr>
                    <td style="background-color: #1a5632; padding: 30px 40px; text-align: center;">
                      <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: bold;">Kappa Sigma</h1>
                      <p style="margin: 5px 0 0 0; color: rgba(255,255,255,0.8); font-size: 14px;">Fraternity Portal</p>
                    </td>
                  </tr>
                  <!-- Content -->
                  <tr>
                    <td style="padding: 40px;">
                      <p style="margin: 0 0 20px 0; color: #333333; font-size: 16px; line-height: 1.5;">Hi ${name},</p>
                      <p style="margin: 0 0 20px 0; color: #333333; font-size: 16px; line-height: 1.5;">You requested a verification code to sign in to the Kappa Sigma Portal. Enter this code to complete your sign in:</p>
                      <div style="background-color: #f8f9fa; border: 2px solid #1a5632; border-radius: 8px; padding: 25px; text-align: center; margin: 30px 0;">
                        <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #1a5632;">${code}</span>
                      </div>
                      <p style="margin: 0 0 10px 0; color: #666666; font-size: 14px; line-height: 1.5;">This code will expire in 10 minutes.</p>
                      <p style="margin: 0; color: #999999; font-size: 13px; line-height: 1.5;">If you did not request this code, you can safely ignore this email. Someone may have entered your email address by mistake.</p>
                    </td>
                  </tr>
                  <!-- Footer -->
                  <tr>
                    <td style="background-color: #f8f9fa; padding: 25px 40px; border-top: 1px solid #eeeeee;">
                      <p style="margin: 0 0 5px 0; color: #1a5632; font-size: 14px; font-weight: bold; text-align: center;">A.E.K.D.B.</p>
                      <p style="margin: 0; color: #999999; font-size: 12px; text-align: center;">Kappa Sigma Fraternity</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    });
    console.log(`[Auth] Email sent successfully to ${email}`);
    return true;
  } catch (error: any) {
    console.error("[Auth] Failed to send email:", error.message);
    if (error.response) {
      console.error("[Auth] SendGrid error details:", JSON.stringify(error.response.body));
    }
    console.log(`[Auth] Email delivery failed but code was logged above. Code for ${email}: ${code}`);
    return true;
  }
}

export async function setupCustomAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());

  app.post("/api/auth/request-code", async (req, res) => {
    try {
      const { contact } = requestCodeSchema.parse(req.body);
      const normalizedContact = contact.trim().toLowerCase();

      let person: { id: number; name: string; email: string | null; type: "district" | "chapter" | "member"; chapterId?: number; position?: string } | null = null;

      const districtOfficer = await storage.findDistrictOfficerByPhoneOrEmail("", normalizedContact);
      if (districtOfficer && districtOfficer.email) {
        person = { id: districtOfficer.id, name: districtOfficer.name, email: districtOfficer.email, type: "district", position: districtOfficer.position };
      }

      if (!person) {
        const chapterOfficer = await storage.findOfficerByPhoneOrEmail("", normalizedContact);
        if (chapterOfficer && chapterOfficer.email) {
          person = { id: chapterOfficer.id, name: chapterOfficer.name, email: chapterOfficer.email, type: "chapter", chapterId: chapterOfficer.chapterId, position: chapterOfficer.position };
        }
      }

      if (!person) {
        const chapterMember = await storage.findChapterMemberByPhoneOrEmail("", normalizedContact);
        if (chapterMember && chapterMember.email) {
          person = { id: chapterMember.id, name: chapterMember.name, email: chapterMember.email, type: "member", chapterId: chapterMember.chapterId };
        }
      }

      if (!person || !person.email) {
        return res.status(404).json({ message: "No member found with that email address" });
      }

      const code = generateCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      await storage.createVerificationToken({
        email: person.email,
        code,
        officerType: person.type,
        officerId: person.id,
        expiresAt,
      });

      const emailSent = await sendVerificationEmail(person.email, code, person.name);
      
      if (!emailSent) {
        return res.status(500).json({ message: "Failed to send verification email" });
      }

      const maskedEmail = person.email.replace(/(.{2})(.*)(@.*)/, "$1***$3");
      res.json({ 
        message: "Verification code sent",
        email: maskedEmail,
        fullEmail: person.email,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      console.error("[Auth] Request code error:", err);
      res.status(500).json({ message: "Failed to send verification code" });
    }
  });

  app.post("/api/auth/verify-code", async (req, res) => {
    try {
      const { email, code } = verifyCodeSchema.parse(req.body);

      const token = await storage.findValidVerificationToken(email, code);
      
      if (!token) {
        return res.status(400).json({ message: "Invalid or expired code" });
      }

      if (token.attemptCount >= 5) {
        return res.status(400).json({ message: "Too many attempts. Please request a new code." });
      }

      if (token.code !== code) {
        await storage.incrementTokenAttempts(token.id);
        return res.status(400).json({ message: "Invalid code" });
      }

      await storage.consumeVerificationToken(token.id);

      let userData: any = null;
      if (token.officerType === "district") {
        userData = await storage.getDistrictOfficer(token.officerId);
      } else if (token.officerType === "chapter") {
        userData = await storage.getOfficer(token.officerId);
      } else if (token.officerType === "member") {
        userData = await storage.getChapterMember(token.officerId);
      }

      if (!userData) {
        return res.status(400).json({ message: "User not found" });
      }

      const primaryRole = token.officerType === "member" ? "Member" : userData.position;
      let allRoles: string[] = [primaryRole];
      let allTypes: string[] = [token.officerType];

      if (token.officerType === "district" && userData.additionalPositions && Array.isArray(userData.additionalPositions) && userData.additionalPositions.length > 0) {
        const additionalCodes = userData.additionalPositions as string[];
        allRoles = [primaryRole, ...additionalCodes];

        const positionRecords = await storage.getOfficerPositions();
        for (const code of additionalCodes) {
          const posRecord = positionRecords.find(p => p.code === code);
          if (posRecord && !allTypes.includes(posRecord.type)) {
            allTypes.push(posRecord.type);
          }
        }
      }

      let chapterId = token.officerType === "district" ? null : userData.chapterId;
      let chapterName: string | null = null;
      let districtId: number | null = null;

      if (chapterId) {
        const chapter = await storage.getChapter(chapterId);
        if (chapter) {
          chapterName = chapter.name;
          districtId = chapter.districtId;
        }
      }

      // District officers (DGM/ADGM/SEC/etc.) have no chapter, so carry their
      // own districtId straight from the district_officers record. The PNM
      // chapter picker uses this to scope/order chapters by district.
      if (token.officerType === "district" && districtId == null && (userData as any).districtId != null) {
        districtId = (userData as any).districtId;
      }

      (req.session as any).user = {
        id: token.officerId,
        email: token.email,
        name: userData.name,
        officerType: token.officerType,
        officerRole: primaryRole,
        allRoles,
        allTypes,
        chapterId,
        chapterName,
        districtId,
        isSystemAdmin: isSystemAdmin(token.email) || await storage.isSystemAdminEmail(token.email),
        canAccessSettings: token.officerType === "district" ? (userData.canAccessSettings ?? false) : false,
      };

      res.json({ 
        message: "Login successful",
        user: (req.session as any).user,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      console.error("[Auth] Verify code error:", err);
      res.status(500).json({ message: "Verification failed" });
    }
  });

  app.get("/api/auth/user", async (req, res) => {
    const sessionData = req.session as any;
    const user = sessionData?.user;
    if (!user) {
      return res.status(401).json({ message: "Not authenticated" });
    }
    // Self-heal: older sessions for district officers were created without a
    // districtId. Backfill it so the PNM chapter picker can scope by district
    // without forcing a re-login.
    if (user.officerType === "district" && (user.districtId === null || user.districtId === undefined) && typeof user.id === "number") {
      try {
        const officer = await storage.getDistrictOfficer(user.id);
        if (officer && (officer as any).districtId != null) {
          user.districtId = (officer as any).districtId;
        }
      } catch { /* non-fatal */ }
    }
    if (sessionData.impersonating) {
      res.json({ ...user, isImpersonating: true, impersonatedBy: sessionData.originalUser?.email });
    } else {
      res.json({ ...user, isImpersonating: false });
    }
  });

  app.post("/api/auth/impersonate", async (req, res) => {
    try {
      const sessionData = req.session as any;
      const currentUser = sessionData?.user;
      if (!currentUser) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const realUser = sessionData.originalUser || currentUser;
      if (!isSystemAdmin(realUser)) {
        return res.status(403).json({ message: "Only the System Administrator can impersonate users" });
      }

      const { email } = req.body;
      if (!email || typeof email !== "string") {
        return res.status(400).json({ message: "Email address is required" });
      }

      const normalizedEmail = email.trim().toLowerCase();

      let person: { id: number; name: string; email: string | null; type: "district" | "chapter" | "member"; chapterId?: number; position?: string; canAccessSettings?: boolean } | null = null;

      const districtOfficer = await storage.findDistrictOfficerByPhoneOrEmail("", normalizedEmail);
      if (districtOfficer && districtOfficer.email) {
        person = { id: districtOfficer.id, name: districtOfficer.name, email: districtOfficer.email, type: "district", position: districtOfficer.position, canAccessSettings: (districtOfficer as any).canAccessSettings };
      }

      if (!person) {
        const chapterOfficer = await storage.findOfficerByPhoneOrEmail("", normalizedEmail);
        if (chapterOfficer && chapterOfficer.email) {
          person = { id: chapterOfficer.id, name: chapterOfficer.name, email: chapterOfficer.email, type: "chapter", chapterId: chapterOfficer.chapterId, position: chapterOfficer.position };
        }
      }

      if (!person) {
        const chapterMember = await storage.findChapterMemberByPhoneOrEmail("", normalizedEmail);
        if (chapterMember && chapterMember.email) {
          person = { id: chapterMember.id, name: chapterMember.name, email: chapterMember.email, type: "member", chapterId: chapterMember.chapterId };
        }
      }

      if (!person || !person.email) {
        return res.status(404).json({ message: "No officer or member found with that email address" });
      }

      if (!sessionData.originalUser) {
        sessionData.originalUser = { ...currentUser };
      }

      const impersonateRole = person.type === "member" ? "Member" : person.position;
      let impersonateAllRoles: string[] = [impersonateRole || "Member"];
      let impersonateAllTypes: string[] = [person.type];

      if (person.type === "district") {
        const fullOfficer = await storage.getDistrictOfficer(person.id);
        if (fullOfficer && fullOfficer.additionalPositions && Array.isArray(fullOfficer.additionalPositions) && fullOfficer.additionalPositions.length > 0) {
          const additionalCodes = fullOfficer.additionalPositions as string[];
          impersonateAllRoles = [impersonateRole || "Member", ...additionalCodes];
          const positionRecords = await storage.getOfficerPositions();
          for (const code of additionalCodes) {
            const posRecord = positionRecords.find(p => p.code === code);
            if (posRecord && !impersonateAllTypes.includes(posRecord.type)) {
              impersonateAllTypes.push(posRecord.type);
            }
          }
        }
      }

      let impChapterId = person.type === "district" ? null : person.chapterId;
      let impChapterName: string | null = null;
      let impDistrictId: number | null = null;

      if (impChapterId) {
        const chapter = await storage.getChapter(impChapterId);
        if (chapter) {
          impChapterName = chapter.name;
          impDistrictId = chapter.districtId;
        }
      }

      sessionData.user = {
        id: person.id,
        email: person.email,
        name: person.name,
        officerType: person.type,
        officerRole: impersonateRole,
        allRoles: impersonateAllRoles,
        allTypes: impersonateAllTypes,
        chapterId: impChapterId,
        chapterName: impChapterName,
        districtId: impDistrictId,
        isSystemAdmin: isSystemAdmin(person.email) || await storage.isSystemAdminEmail(person.email),
        canAccessSettings: person.type === "district" ? (person.canAccessSettings ?? false) : false,
      };
      sessionData.impersonating = true;

      res.json({
        message: `Now impersonating ${person.name}`,
        user: { ...sessionData.user, isImpersonating: true, impersonatedBy: sessionData.originalUser.email },
      });
    } catch (err) {
      console.error("[Auth] Impersonate error:", err);
      res.status(500).json({ message: "Failed to impersonate user" });
    }
  });

  app.post("/api/auth/stop-impersonate", (req, res) => {
    const sessionData = req.session as any;
    if (!sessionData?.originalUser) {
      return res.status(400).json({ message: "Not currently impersonating anyone" });
    }

    sessionData.user = { ...sessionData.originalUser };
    delete sessionData.originalUser;
    sessionData.impersonating = false;

    res.json({
      message: "Stopped impersonating",
      user: sessionData.user,
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Logout failed" });
      }
      res.clearCookie("connect.sid");
      res.json({ message: "Logged out successfully" });
    });
  });

  app.get("/api/logout", (req, res) => {
    req.session.destroy((err) => {
      res.redirect("/");
    });
  });
}

export const isAuthenticated: RequestHandler = (req, res, next) => {
  const user = (req.session as any)?.user;
  if (!user) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
};
