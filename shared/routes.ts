import { z } from 'zod';
import { insertAnnouncementSchema, insertChapterSchema, insertSocialLinkSchema, insertDistrictSettingsSchema, insertOfficerSchema, insertDistrictOfficerSchema, insertEventSchema, insertChapterHighlightSchema, insertChapterMemberSchema, chapters, announcements, socialLinks, users, districtSettings, officers, districtOfficers, events, chapterHighlights, chapterMembers } from './schema';

// Extended event schema that accepts date strings and transforms to Date objects for API use
const eventApiInputSchema = insertEventSchema.extend({
  startDate: z.union([z.string(), z.date()]).transform((val) => 
    typeof val === 'string' ? new Date(val) : val
  ),
  endDate: z.union([z.string(), z.date()]).transform((val) => 
    typeof val === 'string' ? new Date(val) : val
  ),
});

export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

export const api = {
  district: {
    get: {
      method: 'GET' as const,
      path: '/api/district',
      responses: {
        200: z.custom<typeof districtSettings.$inferSelect>(),
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/district',
      input: insertDistrictSettingsSchema.partial(),
      responses: {
        200: z.custom<typeof districtSettings.$inferSelect>(),
      },
    },
  },
  chapters: {
    list: {
      method: 'GET' as const,
      path: '/api/chapters',
      responses: {
        200: z.array(z.custom<typeof chapters.$inferSelect>()),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/chapters/:id',
      responses: {
        200: z.custom<typeof chapters.$inferSelect & { socialLinks: typeof socialLinks.$inferSelect[]; officers: typeof users.$inferSelect[] }>(),
        404: errorSchemas.notFound,
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/chapters',
      input: insertChapterSchema,
      responses: {
        201: z.custom<typeof chapters.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/chapters/:id',
      input: insertChapterSchema.partial(),
      responses: {
        200: z.custom<typeof chapters.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/chapters/:id',
      responses: {
        204: z.void(),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
  },
  announcements: {
    list: {
      method: 'GET' as const,
      path: '/api/announcements',
      input: z.object({
        chapterId: z.string().optional(),
      }).optional(),
      responses: {
        200: z.array(z.custom<typeof announcements.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/announcements',
      input: insertAnnouncementSchema,
      responses: {
        201: z.custom<typeof announcements.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  socialLinks: {
    create: {
      method: 'POST' as const,
      path: '/api/social-links',
      input: insertSocialLinkSchema,
      responses: {
        201: z.custom<typeof socialLinks.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/social-links/:id',
      responses: {
        204: z.void(),
        404: errorSchemas.notFound,
      },
    },
  },
  users: {
    me: {
        method: 'GET' as const,
        path: '/api/user',
        responses: {
            200: z.custom<typeof users.$inferSelect>().nullable(),
        }
    },
    list: {
        method: 'GET' as const,
        path: '/api/users',
        responses: {
            200: z.array(z.custom<typeof users.$inferSelect>()),
        }
    },
    updateRole: {
        method: 'PATCH' as const,
        path: '/api/users/:id/role',
        input: z.object({
            role: z.string().optional(),
            officerRole: z.string().optional(),
            chapterId: z.number().optional().nullable(),
        }),
        responses: {
            200: z.custom<typeof users.$inferSelect>(),
        }
    }
  },
  officers: {
    list: {
      method: 'GET' as const,
      path: '/api/chapters/:chapterId/officers',
      responses: {
        200: z.array(z.custom<typeof officers.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/chapters/:chapterId/officers',
      input: insertOfficerSchema.omit({ chapterId: true }),
      responses: {
        201: z.custom<typeof officers.$inferSelect>(),
        400: z.object({ message: z.string() }),
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/officers/:id',
      input: insertOfficerSchema.partial().omit({ chapterId: true }),
      responses: {
        200: z.custom<typeof officers.$inferSelect>(),
        404: z.object({ message: z.string() }),
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/officers/:id',
      responses: {
        204: z.void(),
        404: z.object({ message: z.string() }),
      },
    },
  },
  districtOfficers: {
    list: {
      method: 'GET' as const,
      path: '/api/district/officers',
      responses: {
        200: z.array(z.custom<typeof districtOfficers.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/district/officers',
      input: insertDistrictOfficerSchema,
      responses: {
        201: z.custom<typeof districtOfficers.$inferSelect>(),
        400: z.object({ message: z.string() }),
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/district/officers/:id',
      input: insertDistrictOfficerSchema.partial(),
      responses: {
        200: z.custom<typeof districtOfficers.$inferSelect>(),
        404: z.object({ message: z.string() }),
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/district/officers/:id',
      responses: {
        204: z.void(),
        404: z.object({ message: z.string() }),
      },
    },
  },
  events: {
    list: {
      method: 'GET' as const,
      path: '/api/events',
      responses: {
        200: z.array(z.custom<typeof events.$inferSelect>()),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/events/:id',
      responses: {
        200: z.custom<typeof events.$inferSelect>(),
        404: z.object({ message: z.string() }),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/events',
      input: eventApiInputSchema,
      responses: {
        201: z.custom<typeof events.$inferSelect>(),
        400: z.object({ message: z.string() }),
        403: z.object({ message: z.string() }),
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/events/:id',
      input: eventApiInputSchema.partial(),
      responses: {
        200: z.custom<typeof events.$inferSelect>(),
        403: z.object({ message: z.string() }),
        404: z.object({ message: z.string() }),
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/events/:id',
      responses: {
        204: z.void(),
        403: z.object({ message: z.string() }),
        404: z.object({ message: z.string() }),
      },
    },
  },
  highlights: {
    list: {
      method: 'GET' as const,
      path: '/api/chapters/:chapterId/highlights',
      responses: {
        200: z.array(z.custom<typeof chapterHighlights.$inferSelect>()),
      },
    },
    listAll: {
      method: 'GET' as const,
      path: '/api/highlights',
      responses: {
        200: z.array(z.custom<typeof chapterHighlights.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/chapters/:chapterId/highlights',
      input: insertChapterHighlightSchema.omit({ chapterId: true }),
      responses: {
        201: z.custom<typeof chapterHighlights.$inferSelect>(),
        400: z.object({ message: z.string() }),
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/highlights/:id',
      responses: {
        204: z.void(),
        404: z.object({ message: z.string() }),
      },
    },
  },
  members: {
    list: {
      method: 'GET' as const,
      path: '/api/chapters/:chapterId/members',
      responses: {
        200: z.array(z.custom<typeof chapterMembers.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/chapters/:chapterId/members',
      input: insertChapterMemberSchema.omit({ chapterId: true }),
      responses: {
        201: z.custom<typeof chapterMembers.$inferSelect>(),
        400: z.object({ message: z.string() }),
      },
    },
    bulkCreate: {
      method: 'POST' as const,
      path: '/api/chapters/:chapterId/members/bulk',
      input: z.object({
        members: z.array(insertChapterMemberSchema.omit({ chapterId: true })),
        replaceExisting: z.boolean().optional(),
      }),
      responses: {
        201: z.array(z.custom<typeof chapterMembers.$inferSelect>()),
        400: z.object({ message: z.string() }),
      },
    },
    update: {
      method: 'PATCH' as const,
      path: '/api/members/:id',
      input: insertChapterMemberSchema.partial(),
      responses: {
        200: z.custom<typeof chapterMembers.$inferSelect>(),
        404: z.object({ message: z.string() }),
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/members/:id',
      responses: {
        204: z.void(),
        404: z.object({ message: z.string() }),
      },
    },
  }
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}
