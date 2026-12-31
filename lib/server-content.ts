import { defaultContent, SiteContent } from '@/lib/content-data';
import { getSupabaseServiceClient } from '@/lib/supabase';

export async function loadServerContent(): Promise<SiteContent> {
  try {
    const supabase = getSupabaseServiceClient();
    const { data, error } = await supabase
      .from('site_content')
      .select('content')
      .eq('id', 'main')
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return defaultContent;
      }
      throw error;
    }

    return { ...defaultContent, ...(data?.content || defaultContent) };
  } catch (error) {
    console.warn('[Content] Failed to load content from Supabase. Using default content fallback.', error);
    return defaultContent;
  }
}
