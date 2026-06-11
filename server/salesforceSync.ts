import crypto from "crypto";

const ENCRYPTION_KEY = crypto
  .createHash("sha256")
  .update(process.env.SESSION_SECRET || "fallback-key-change-in-prod")
  .digest();
const IV_LENGTH = 16;

export function encryptPassword(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-cbc", ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
  return iv.toString("hex") + ":" + encrypted.toString("hex");
}

export function decryptPassword(encrypted: string): string {
  const [ivHex, encHex] = encrypted.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const encBuf = Buffer.from(encHex, "hex");
  const decipher = crypto.createDecipheriv("aes-256-cbc", ENCRYPTION_KEY, iv);
  const decrypted = Buffer.concat([decipher.update(encBuf), decipher.final()]);
  return decrypted.toString();
}

export interface SalesforceSession {
  sessionId: string;
  instanceUrl: string;
}

export interface SalesforceMember {
  sfId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  memberType: string;
  status: string | null;
}

export interface SyncResult {
  added: number;
  updated: number;
  skipped: number;
  total: number;
  error?: string;
}

/**
 * OAuth 2.0 Username-Password flow for Salesforce Community (Experience Cloud) users.
 * Requires a Connected App configured in the Salesforce org.
 */
export async function salesforceOAuthLogin(
  username: string,
  password: string,
  config: { instanceUrl: string; clientId: string; clientSecret: string }
): Promise<SalesforceSession> {
  const base = config.instanceUrl.replace(/\/$/, "");
  const tokenUrl = `${base}/services/oauth2/token`;

  const params = new URLSearchParams({
    grant_type: "password",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    username,
    password,
  });

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  const data = await response.json() as {
    access_token?: string;
    instance_url?: string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || data.error) {
    throw new Error(
      data.error_description ||
      data.error ||
      `Salesforce OAuth error (${response.status})`
    );
  }

  if (!data.access_token || !data.instance_url) {
    throw new Error("Salesforce OAuth response missing access_token or instance_url");
  }

  return { sessionId: data.access_token, instanceUrl: data.instance_url };
}

export async function fetchChapterMembers(
  session: SalesforceSession,
  salesforceChapterId: string
): Promise<SalesforceMember[]> {
  const query = encodeURIComponent(
    `SELECT Id, FirstName, LastName, Email, Phone, MobilePhone FROM Contact WHERE AccountId = '${salesforceChapterId}' ORDER BY LastName, FirstName`
  );

  const response = await fetch(
    `${session.instanceUrl}/services/data/v59.0/query?q=${query}`,
    {
      headers: {
        Authorization: `Bearer ${session.sessionId}`,
        "Content-Type": "application/json",
      },
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    let errMsg = `Salesforce API error (${response.status})`;
    try {
      const errJson = JSON.parse(errText);
      if (Array.isArray(errJson) && errJson[0]?.message) {
        errMsg = errJson[0].message;
      }
    } catch {}
    throw new Error(errMsg);
  }

  const data = (await response.json()) as {
    records: Array<{
      Id: string;
      FirstName: string | null;
      LastName: string | null;
      Email: string | null;
      Phone: string | null;
      MobilePhone: string | null;
    }>;
    totalSize: number;
  };

  return data.records.map((r) => ({
    sfId: r.Id,
    firstName: r.FirstName || "",
    lastName: r.LastName || "",
    email: r.Email || null,
    phone: r.Phone || r.MobilePhone || null,
    memberType: "active",
    status: "Good Standing",
  }));
}
