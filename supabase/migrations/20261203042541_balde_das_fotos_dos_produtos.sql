-- As fotos que sobem na aba Imagens do Catálogo. Ficam num balde do próprio
-- ZYNTRA, com endereço público e sem prazo — diferente dos links assinados do
-- S3 do Bling, que vencem. O ML precisa conseguir baixar a foto pelo endereço
-- para publicar, então o balde é público para leitura.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "produtos: qualquer um vê" on storage.objects
  for select using (bucket_id = 'produtos');
create policy "produtos: quem mexe no catálogo sobe" on storage.objects
  for insert with check (bucket_id = 'produtos' and (select public.pode('mexer_catalogo')));
create policy "produtos: quem mexe no catálogo apaga" on storage.objects
  for delete using (bucket_id = 'produtos' and (select public.pode('mexer_catalogo')));
