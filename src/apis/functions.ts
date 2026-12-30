import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabaseClient } from './common';

/** Calls an Edge Function. Throws an Error whose message can be shown to the user. */
export async function invokeFunction<T>(name: string, body: FormData | Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseClient.functions.invoke(name, { body });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const reply = await error.context.json().catch(() => null);
      if (typeof reply?.error === 'string') throw new Error(reply.error);
    }
    throw new Error('Không thể kết nối máy chủ. Vui lòng thử lại!');
  }
  return data.data as T;
}
