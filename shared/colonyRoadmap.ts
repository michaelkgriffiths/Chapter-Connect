// Default Colony Roadmap template, sourced from the Kappa Sigma "Colony Roadmap"
// program document. Used to seed a colony's checklist the first time its
// Colony Road Map tab is opened. Each item becomes one row in
// `colony_roadmap_items` (see shared/schema.ts).

export type ColonyRoadmapCategory =
  | "operational"
  | "workshop"
  | "collective"
  | "administrative";

export const COLONY_ROADMAP_CATEGORY_LABELS: Record<ColonyRoadmapCategory, string> = {
  operational: "Operational Programs",
  workshop: "Educational Workshops",
  collective: "Collective Colony Tasks",
  administrative: "Administrative Tasks",
};

// Order categories appear in the UI.
export const COLONY_ROADMAP_CATEGORY_ORDER: ColonyRoadmapCategory[] = [
  "operational",
  "workshop",
  "collective",
  "administrative",
];

export interface ColonyRoadmapTemplateItem {
  category: ColonyRoadmapCategory;
  title: string;
  description: string;
}

// The fixed list of Operational Program titles. Colony files are associated with
// one of these via a dropdown, and these items use the two-step
// "Submit for Review" → "Accepted" approval flow. Derived from the template so
// the list stays in sync with COLONY_ROADMAP_TEMPLATE.
export const OPERATIONAL_PROGRAMS: string[] = [
  "Chapter By-Laws",
  "Recruitment Program",
  "Risk Management Program",
  "Scholarship Program",
  "Brothers in Action Program",
  "Public Relations Program",
  "Business Plan",
];

// Sentinel `operationalProgram` tag for colony files that are Letters of
// Recommendation. These are NOT one of the 7 Operational Programs — they are
// uploaded for the Final Petition and merged into the combined PDF right after
// the cover letter. Kept out of OPERATIONAL_PROGRAMS so the roadmap's program
// grouping/approval flow ignores them.
export const LETTERS_OF_RECOMMENDATION = "Letters of Recommendation";

export const COLONY_ROADMAP_TEMPLATE: ColonyRoadmapTemplateItem[] = [
  // --- Operational Programs (7) ---
  {
    category: "operational",
    title: "Chapter By-Laws",
    description:
      "Develop by-laws in accordance with the Kappa Sigma national by-laws that outline basic guidelines for membership and Colony operations.",
  },
  {
    category: "operational",
    title: "Recruitment Program",
    description:
      "Implement a program that details the Colony's recruitment approach, including a plan for outreach to students, sample events and promotional materials.",
  },
  {
    category: "operational",
    title: "Risk Management Program",
    description:
      "Implement a program that encourages social events and activities in line with the Code of Conduct, and details the process for resolving violations by individual members.",
  },
  {
    category: "operational",
    title: "Scholarship Program",
    description:
      "Implement a program that outlines the minimum academic requirements for Colony members and promotes academic success.",
  },
  {
    category: "operational",
    title: "Brothers in Action Program",
    description:
      "Implement a Brothers in Action program that facilitates membership development and brotherhood among the Colony members.",
  },
  {
    category: "operational",
    title: "Public Relations Program",
    description:
      "Implement a program that details the communications plan, including outreach to campus and the local community, social media presence and communications with members and alumni volunteers.",
  },
  {
    category: "operational",
    title: "Business Plan",
    description:
      "Within 30 days of the Kick-off meeting, create a business plan outlining goals for the next 3 years, submitted to the AA, DGM, and Colony Development Commission for review.",
  },

  // --- Educational Workshops (7) ---
  {
    category: "workshop",
    title: "Code of Conduct Workshop",
    description:
      "All members must attend a Code of Conduct workshop that outlines requirements and reinforces the importance of following the Code of Conduct.",
  },
  {
    category: "workshop",
    title: "Professional Development Workshop",
    description:
      "All members must attend a workshop covering topics such as time management, career development or academic success. May be led by a volunteer or campus official.",
  },
  {
    category: "workshop",
    title: "My Brother's Keeper Workshop",
    description:
      "All members must attend a My Brother's Keeper (MBK) workshop led by a local volunteer, reinforcing the importance of mutual protection among the members.",
  },
  {
    category: "workshop",
    title: "Sexual Assault Awareness Workshop",
    description:
      "All members must attend a workshop led by a local volunteer or campus official that raises awareness and provides education around sexual assault.",
  },
  {
    category: "workshop",
    title: "Executive Committee Workshop",
    description:
      "The Executive Committee (EC) must attend a workshop covering the roles and responsibilities of the EC and guiding members through goal setting to complete the Colony program.",
  },
  {
    category: "workshop",
    title: "Ritual Workshop",
    description:
      "All members must attend a Ritual workshop led by a local volunteer that reinforces the principles of the Pledging Ceremony and provides study tips for learning the ritual.",
  },
  {
    category: "workshop",
    title: "Diversity, Equity & Inclusion Workshop",
    description:
      "All members must attend a workshop held by a member of the Diversity, Equity, and Inclusion Commission or a University/College administrator.",
  },

  // --- Collective Colony Tasks (6) ---
  {
    category: "collective",
    title: "Champion Quest (Recruitment)",
    description:
      "The Colony must be at a minimum size of 60 members unless otherwise approved by the SEC.",
  },
  {
    category: "collective",
    title: "A Greater Cause (Service & Philanthropy)",
    description:
      "Report a minimum of 30 service hours per member, calculated by dividing total reported hours by total members at the time of petition.",
  },
  {
    category: "collective",
    title: "Campus Involvement",
    description:
      "All members must participate in at least one additional campus organization.",
  },
  {
    category: "collective",
    title: "Chartering Fee",
    description:
      "Submit a $3,000 Chartering Fee, which may be fundraised or collected from the individual Colony members.",
  },
  {
    category: "collective",
    title: "Installation Dates",
    description:
      "Submit two (2) requested Installation dates, as well as planned locations for the initiation rooms and banquet.",
  },
  {
    category: "collective",
    title: "Submit Final Petition",
    description:
      "Submit the final petition to the Director of Chapter Operations and the Colony & Expansion Commissioner.",
  },

  // --- Administrative Tasks (4) ---
  {
    category: "administrative",
    title: "Initiation Fees",
    description:
      "Submit $150 for each Colony Member to be initiated.",
  },
  {
    category: "administrative",
    title: "Initiation Paperwork",
    description:
      "Submit initiation paperwork for each Colony Member to be initiated.",
  },
  {
    category: "administrative",
    title: "Letters of Reference",
    description:
      "Collect letters of reference from your DGM, AA, and Campus Official (if applicable).",
  },
  {
    category: "administrative",
    title: "Confirm Final Submissions",
    description:
      "Confirm that all final programs, workshops, financial obligations, and service hours have been submitted to Headquarters.",
  },
];
