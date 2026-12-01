-- Separate private derivatives; original uploads remain in wedding-guest-photos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('wedding-guest-video-playback', 'wedding-guest-video-playback', false, 1073741824, array['video/mp4']),
  ('wedding-guest-video-posters', 'wedding-guest-video-posters', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;
