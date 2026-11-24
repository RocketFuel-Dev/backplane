import { DatabaseSync } from 'node:sqlite';
import { SITE_DETAIL_GROUPS, SiteDetailField } from '../../../shared/siteDetails';
import { detailStore } from './details';

/**
 * Rackspace details of a site (a site is its rackspace): facility, rack, status and power.
 * Every field is optional; unknown values are null. Editing them bumps the site's revision.
 */
export const siteDetails = detailStore<SiteDetailField>(SITE_DETAIL_GROUPS, 'site_details', 'site_id');

