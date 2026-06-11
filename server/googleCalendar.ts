// Google Calendar Integration
// Uses Replit's Google Calendar connector for authentication

import { google, calendar_v3 } from 'googleapis';

let connectionSettings: any;

async function getAccessToken() {
  if (connectionSettings && connectionSettings.settings.expires_at && new Date(connectionSettings.settings.expires_at).getTime() > Date.now()) {
    return connectionSettings.settings.access_token;
  }
  
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!xReplitToken) {
    throw new Error('X_REPLIT_TOKEN not found for repl/depl');
  }

  connectionSettings = await fetch(
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=google-calendar',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  if (!connectionSettings) {
    throw new Error('Google Calendar not connected. Please set up the Google Calendar integration in Replit.');
  }

  const accessToken = connectionSettings?.settings?.access_token || connectionSettings?.settings?.oauth?.credentials?.access_token;

  if (!accessToken) {
    throw new Error('Google Calendar access token not available. Please reconnect the Google Calendar integration.');
  }
  return accessToken;
}

async function getUncachableGoogleCalendarClient() {
  const accessToken = await getAccessToken();

  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({
    access_token: accessToken
  });

  return google.calendar({ version: 'v3', auth: oauth2Client });
}

export interface CalendarEvent {
  id?: string;
  title: string;
  description?: string | null;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
}

export async function createGoogleCalendarEvent(calendarId: string, event: CalendarEvent): Promise<string | null> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    const eventResource: calendar_v3.Schema$Event = {
      summary: event.title,
      description: event.description || undefined,
    };

    if (event.allDay) {
      eventResource.start = {
        date: event.startDate.toISOString().split('T')[0],
      };
      eventResource.end = {
        date: event.endDate.toISOString().split('T')[0],
      };
    } else {
      eventResource.start = {
        dateTime: event.startDate.toISOString(),
        timeZone: 'America/Chicago',
      };
      eventResource.end = {
        dateTime: event.endDate.toISOString(),
        timeZone: 'America/Chicago',
      };
    }

    const response = await calendar.events.insert({
      calendarId,
      requestBody: eventResource,
    });

    return response.data.id || null;
  } catch (error) {
    console.error('Error creating Google Calendar event:', error);
    throw error;
  }
}

export async function updateGoogleCalendarEvent(calendarId: string, eventId: string, event: CalendarEvent): Promise<void> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    const eventResource: calendar_v3.Schema$Event = {
      summary: event.title,
      description: event.description || undefined,
    };

    if (event.allDay) {
      eventResource.start = {
        date: event.startDate.toISOString().split('T')[0],
      };
      eventResource.end = {
        date: event.endDate.toISOString().split('T')[0],
      };
    } else {
      eventResource.start = {
        dateTime: event.startDate.toISOString(),
        timeZone: 'America/Chicago',
      };
      eventResource.end = {
        dateTime: event.endDate.toISOString(),
        timeZone: 'America/Chicago',
      };
    }

    await calendar.events.update({
      calendarId,
      eventId,
      requestBody: eventResource,
    });
  } catch (error) {
    console.error('Error updating Google Calendar event:', error);
    throw error;
  }
}

export async function deleteGoogleCalendarEvent(calendarId: string, eventId: string): Promise<void> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    await calendar.events.delete({
      calendarId,
      eventId,
    });
  } catch (error) {
    console.error('Error deleting Google Calendar event:', error);
    throw error;
  }
}

export async function createMeetingLink(calendarId: string, chapterName: string): Promise<string | null> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    // Create an all-day event with Google Meet conferencing to get a persistent Meet link
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    const eventResource: calendar_v3.Schema$Event = {
      summary: `${chapterName} Virtual Room`,
      description: `Persistent virtual meeting room for ${chapterName}. This event provides the chapter's Google Meet link.`,
      start: {
        date: today.toISOString().split('T')[0],
      },
      end: {
        date: tomorrow.toISOString().split('T')[0], // End date must be exclusive (next day)
      },
      conferenceData: {
        createRequest: {
          requestId: `${chapterName.replace(/\s+/g, '-').toLowerCase()}-${Date.now()}`,
          conferenceSolutionKey: {
            type: 'hangoutsMeet',
          },
        },
      },
      visibility: 'private',
      transparency: 'transparent', // Doesn't block time
    };

    const response = await calendar.events.insert({
      calendarId,
      requestBody: eventResource,
      conferenceDataVersion: 1, // Required to create conference data
    });

    // Extract the Meet link from the response
    const meetLink = response.data.conferenceData?.entryPoints?.find(
      (ep) => ep.entryPointType === 'video'
    )?.uri;

    return meetLink || null;
  } catch (error) {
    console.error('Error creating Google Meet link:', error);
    throw error;
  }
}

export async function createSecondaryCalendar(name: string, description?: string): Promise<string | null> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    const response = await calendar.calendars.insert({
      requestBody: {
        summary: name,
        description: description || `Calendar for ${name}`,
        timeZone: 'America/Chicago',
      },
    });
    
    return response.data.id || null;
  } catch (error) {
    console.error('Error creating secondary calendar:', error);
    throw error;
  }
}

export async function listCalendars(): Promise<calendar_v3.Schema$CalendarListEntry[]> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    const response = await calendar.calendarList.list();
    return response.data.items || [];
  } catch (error) {
    console.error('Error listing calendars:', error);
    throw error;
  }
}

export async function findCalendarByName(name: string): Promise<{ id: string; summary: string } | null> {
  try {
    const calendars = await listCalendars();
    const found = calendars.find(cal => cal.summary === name);
    if (found && found.id) {
      return { id: found.id, summary: found.summary || name };
    }
    return null;
  } catch (error) {
    console.error('Error finding calendar by name:', error);
    return null;
  }
}

export async function makeCalendarPublic(calendarId: string): Promise<boolean> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    console.log(`[Calendar] Attempting to make calendar public: ${calendarId}`);
    
    // Add public read access to the calendar
    await calendar.acl.insert({
      calendarId,
      requestBody: {
        role: 'reader',
        scope: {
          type: 'default', // 'default' means public access
        },
      },
    });
    
    console.log(`[Calendar] Successfully made calendar public: ${calendarId}`);
    return true;
  } catch (error: any) {
    // If already public (409 conflict), that's fine
    if (error.code === 409 || error.status === 409) {
      console.log(`[Calendar] Calendar already public (409): ${calendarId}`);
      return true;
    }
    // Log detailed error information
    console.error(`[Calendar] Error making calendar public: ${calendarId}`, {
      code: error.code,
      status: error.status,
      message: error.message,
      errors: error.errors
    });
    return false;
  }
}

export function getICalUrl(calendarId: string): string {
  // Google Calendar public iCal feed URL format
  // The calendarId needs to be URL-encoded since it contains @ and .
  const encodedId = encodeURIComponent(calendarId);
  return `https://calendar.google.com/calendar/ical/${encodedId}/public/basic.ics`;
}

export async function getOrCreateCalendar(name: string, description?: string): Promise<{ calendarId: string; iCalUrl: string; wasCreated: boolean } | null> {
  try {
    // First, check if a calendar with this name already exists
    const existing = await findCalendarByName(name);
    
    if (existing) {
      console.log(`Calendar "${name}" already exists with ID: ${existing.id}`);
      // Make sure it's public
      await makeCalendarPublic(existing.id);
      return {
        calendarId: existing.id,
        iCalUrl: getICalUrl(existing.id),
        wasCreated: false,
      };
    }
    
    // Create new calendar if it doesn't exist
    const calendarId = await createSecondaryCalendar(name, description);
    if (!calendarId) {
      return null;
    }
    
    // Make the new calendar public
    await makeCalendarPublic(calendarId);
    
    console.log(`Created new calendar "${name}" with ID: ${calendarId}`);
    return {
      calendarId,
      iCalUrl: getICalUrl(calendarId),
      wasCreated: true,
    };
  } catch (error) {
    console.error('Error in getOrCreateCalendar:', error);
    throw error;
  }
}

export interface CalendarAccessInfo {
  calendarId: string;
  hasAccess: boolean;
  accessRole?: string;
  summary?: string;
  error?: string;
  errorCode?: number;
}

export async function checkCalendarAccess(calendarId: string): Promise<CalendarAccessInfo> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    // First try calendarList.get - this works if calendar is in user's list
    try {
      const response = await calendar.calendarList.get({ calendarId });
      return {
        calendarId,
        hasAccess: true,
        accessRole: response.data.accessRole || undefined,
        summary: response.data.summary || undefined,
      };
    } catch (listError: any) {
      // If not in user's list, try calendars.get for basic info
      try {
        const response = await calendar.calendars.get({ calendarId });
        return {
          calendarId,
          hasAccess: true,
          accessRole: 'reader', // If calendars.get works but calendarList.get doesn't, usually reader access
          summary: response.data.summary || undefined,
        };
      } catch (calError: any) {
        // No access at all
        return {
          calendarId,
          hasAccess: false,
          error: calError.message || 'No access to this calendar',
          errorCode: calError.code || calError.status,
        };
      }
    }
  } catch (error: any) {
    return {
      calendarId,
      hasAccess: false,
      error: error.message || 'Failed to check calendar access',
      errorCode: error.code || error.status,
    };
  }
}

// Generate ICS content from Google Calendar events
// This allows us to serve calendar feeds even if Google's public sharing is restricted
export async function generateICSFeed(calendarId: string, calendarName: string): Promise<string> {
  try {
    const calendar = await getUncachableGoogleCalendarClient();
    
    // Fetch events from the past month to a year in the future
    const now = new Date();
    const timeMin = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days ago
    const timeMax = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(); // 1 year ahead
    
    const response = await calendar.events.list({
      calendarId,
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 2500,
    });
    
    const events = response.data.items || [];
    
    // Generate ICS content
    const icsLines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Bayou District Portal//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeICSText(calendarName)}`,
      'X-WR-TIMEZONE:America/Chicago',
    ];
    
    for (const event of events) {
      if (!event.start) continue;
      
      const uid = event.id || `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const created = event.created ? formatICSDate(new Date(event.created)) : formatICSDate(new Date());
      const updated = event.updated ? formatICSDate(new Date(event.updated)) : created;
      
      icsLines.push('BEGIN:VEVENT');
      icsLines.push(`UID:${uid}@bayoudistrict.portal`);
      icsLines.push(`DTSTAMP:${formatICSDate(new Date())}`);
      icsLines.push(`CREATED:${created}`);
      icsLines.push(`LAST-MODIFIED:${updated}`);
      
      // Handle all-day events vs timed events
      if (event.start.date) {
        // All-day event
        icsLines.push(`DTSTART;VALUE=DATE:${event.start.date.replace(/-/g, '')}`);
        if (event.end?.date) {
          icsLines.push(`DTEND;VALUE=DATE:${event.end.date.replace(/-/g, '')}`);
        }
      } else if (event.start.dateTime) {
        // Timed event
        icsLines.push(`DTSTART:${formatICSDate(new Date(event.start.dateTime))}`);
        if (event.end?.dateTime) {
          icsLines.push(`DTEND:${formatICSDate(new Date(event.end.dateTime))}`);
        }
      }
      
      if (event.summary) {
        icsLines.push(`SUMMARY:${escapeICSText(event.summary)}`);
      }
      if (event.description) {
        icsLines.push(`DESCRIPTION:${escapeICSText(event.description)}`);
      }
      if (event.location) {
        icsLines.push(`LOCATION:${escapeICSText(event.location)}`);
      }
      
      icsLines.push('END:VEVENT');
    }
    
    icsLines.push('END:VCALENDAR');
    
    return icsLines.join('\r\n');
  } catch (error) {
    console.error('Error generating ICS feed:', error);
    throw error;
  }
}

function formatICSDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeICSText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}
