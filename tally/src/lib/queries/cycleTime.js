import { supabase } from '../supabase'

/**
 * Fetch cycle time analytics for all tasks in a given product_version.
 * Reads from the `task_cycle_time` SQL view.
 *
 * @param {string|null} productVersion  e.g. "v2.3" — pass null to fetch all versions
 * @returns {Promise<{ data: CycleTimeRow[], error: object|null }>}
 */
export async function fetchCycleTimeData(productVersion) {
  let query = supabase
    .from('task_cycle_time')
    .select('*')
    .order('milestone_name', { ascending: true, nullsFirst: false })
    .order('epic_name',      { ascending: true, nullsFirst: false })
    .order('task_name',      { ascending: true })

  if (productVersion) {
    query = query.eq('product_version', productVersion)
  }

  return query
}

/**
 * @typedef {Object} CycleTimeRow
 * @property {string}      task_id
 * @property {string}      task_name
 * @property {string}      product_version
 * @property {string}      current_status
 * @property {number|null} estimate_sp
 * @property {number|null} qa_review_sp
 * @property {string|null} epic_name
 * @property {string|null} milestone_name
 * @property {string|null} assignee_name
 * @property {string|null} first_in_progress_at   ISO timestamp
 * @property {string|null} last_qa_approved_at    ISO timestamp
 * @property {number|null} cycle_time_seconds
 * @property {number}      qa_rejection_count
 * @property {number}      seconds_in_progress
 * @property {number}      seconds_in_code_review
 * @property {number}      seconds_merged_rfb
 * @property {number}      seconds_rfqa
 * @property {number}      seconds_in_qa_review
 * @property {number}      seconds_qa_rejected
 * @property {number}      seconds_blocked
 * @property {number}      seconds_qa_approved
 * @property {number}      seconds_done
 */
