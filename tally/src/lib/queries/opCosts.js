import { supabase } from '../supabase'

export async function fetchOpCosts() {
  return supabase
    .from('op_costs')
    .select('*, releases(id, version_name)')
    .order('billing_date', { ascending: false })
}

export async function insertOpCost(data) {
  const { id, releases, created_at, ...rest } = data
  return supabase
    .from('op_costs')
    .insert([rest])
    .select('*, releases(id, version_name)')
    .single()
}

export async function updateOpCost(id, data) {
  const { releases, created_at, ...rest } = data
  return supabase
    .from('op_costs')
    .update(rest)
    .eq('id', id)
    .select('*, releases(id, version_name)')
    .single()
}

export async function deleteOpCost(id) {
  return supabase.from('op_costs').delete().eq('id', id)
}
