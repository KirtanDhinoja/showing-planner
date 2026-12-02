import { getSupabase } from './supabase';
import { ApiError } from './http';
import type { CreateShowingInput, ShowingRow } from './showings';

const COLUMNS =
  'id, city, address, agent_name, showing_date, slot_start, booked_score, booked_summary';

export async function insertShowing(
  input: CreateShowingInput & { bookedScore: number | null; bookedSummary: string | null },
): Promise<ShowingRow> {
  const { data, error } = await getSupabase()
    .from('showings')
    .insert({
      city: input.city,
      address: input.address,
      agent_name: input.agentName,
      showing_date: input.date,
      slot_start: input.slotStart,
      booked_score: input.bookedScore,
      booked_summary: input.bookedSummary,
    })
    .select(COLUMNS)
    .single();

  if (error) {
    // 23505 = the unique index that blocks double-booking the same property and slot
    if (error.code === '23505') {
      throw new ApiError(
        409,
        'DUPLICATE_SHOWING',
        'This property already has a showing booked for that date and time slot',
      );
    }
    throw new Error(`Database error (${error.code}): ${error.message}`);
  }
  return data as ShowingRow;
}

// Bounded on purpose: never returns an unlimited list.
export async function listUpcomingRows(todayDate: string): Promise<ShowingRow[]> {
  const { data, error } = await getSupabase()
    .from('showings')
    .select(COLUMNS)
    .gte('showing_date', todayDate)
    .order('showing_date', { ascending: true })
    .order('slot_start', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw new Error(`Database error (${error.code}): ${error.message}`);
  return (data ?? []) as ShowingRow[];
}
