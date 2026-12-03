"use server";

import { revalidatePath } from "next/cache";
import { criarClienteServidor } from "@/lib/supabase/server";
import { lerAtributosML, preverPeloTitulo, type AtributoML } from "./ml";

export type EstadoSalvar = { tentativa: number; ok?: boolean; falha?: string };

/** "399,99" e "1.234,5" viram número; vazio vira null; lixo vira NaN. */
function numero(v: string): number | null {
  const s = v.trim();
  const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const TEXTOS = [
  "descricao", "categoria_ml_id", "formato", "unidade", "video_url", "modelo", "marca", "condicao",
  "voltagem", "garantia_unidade", "tipo_garantia", "descricao_longa", "descricao_resumida",
  "descricao_marketplace", "ncm", "cest", "origem", "codigo_anvisa", "meta_title", "meta_description",
] as const;
const INTEIROS = ["peso_liquido_g", "peso_bruto_g", "capacidade_embalagem", "garantia_valor"] as const;
const DECIMAIS = [
  "preco_venda", "profundidade_cm", "largura_cm", "altura_cm", "embalagem_altura_cm",
  "embalagem_largura_cm", "embalagem_comprimento_cm", "aliq_importacao", "aliq_nacional",
  "aliq_estadual", "aliq_municipal", "bc_icms_st_retido", "icms_st_retido", "icms_substituto",
  "preco_maximo_consumidor",
] as const;

const ROTULO: Record<string, string> = {
  peso_liquido_g: "Peso", peso_bruto_g: "Peso da embalagem de envio", capacidade_embalagem: "Capacidade de itens",
  garantia_valor: "Garantia", preco_venda: "Preço", profundidade_cm: "Comprimento", largura_cm: "Largura",
  altura_cm: "Altura", embalagem_altura_cm: "Altura da embalagem", embalagem_largura_cm: "Largura da embalagem",
  embalagem_comprimento_cm: "Comprimento da embalagem", aliq_importacao: "Alíq. importação",
  aliq_nacional: "Alíq. nacional", aliq_estadual: "Alíq. estadual", aliq_municipal: "Alíq. municipal",
  bc_icms_st_retido: "BC ICMS ST retido", icms_st_retido: "ICMS ST retido", icms_substituto: "ICMS substituto",
  preco_maximo_consumidor: "Preço máximo ao consumidor",
};

/**
 * O "Salvar produto": grava todas as abas de uma vez, como na Lexos — o
 * produto e a ficha técnica da categoria escolhida.
 */
export async function salvarProduto(skuId: string, anterior: EstadoSalvar, fd: FormData): Promise<EstadoSalvar> {
  const tentativa = anterior.tentativa + 1;
  const p: Record<string, string> = {};

  for (const k of TEXTOS) {
    const v = fd.get(k);
    if (typeof v === "string") p[k] = v;
  }
  for (const k of [...INTEIROS, ...DECIMAIS]) {
    const v = fd.get(k);
    if (typeof v !== "string") continue;
    const n = numero(v);
    if (Number.isNaN(n)) return { tentativa, falha: `${ROTULO[k] ?? k} não é um número: "${v}".` };
    p[k] = n === null ? "" : String((INTEIROS as readonly string[]).includes(k) ? Math.round(n) : n);
  }

  let ficha: unknown[] = [];
  const bruto = fd.get("ficha");
  if (typeof bruto === "string" && bruto) {
    try {
      ficha = JSON.parse(bruto);
    } catch {
      return { tentativa, falha: "A ficha técnica veio estragada. Recarregue a página." };
    }
  }

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("salvar_produto_catalogo", { p_sku_id: skuId, p });
  if (error) return { tentativa, falha: `Não deu certo: ${error.message}` };
  const r = (Array.isArray(data) ? data[0] : data) as { ok: boolean; motivo: string } | null;
  if (!r?.ok) return { tentativa, falha: FALHAS[r?.motivo ?? ""] ?? "Não foi possível salvar." };

  if (ficha.length) {
    const { data: d2, error: e2 } = await supabase.rpc("salvar_ficha_tecnica", { p_sku_id: skuId, p_atributos: ficha });
    if (e2) return { tentativa, falha: `O produto foi salvo, a ficha técnica não: ${e2.message}` };
    const r2 = (Array.isArray(d2) ? d2[0] : d2) as { ok: boolean; motivo: string } | null;
    if (!r2?.ok) return { tentativa, falha: `O produto foi salvo, a ficha técnica não: ${FALHAS[r2?.motivo ?? ""] ?? r2?.motivo}` };
  }

  revalidatePath(`/catalogo/${skuId}`);
  revalidatePath("/catalogo");
  return { tentativa, ok: true };
}

const FALHAS: Record<string, string> = {
  sem_permissao: "Seu perfil não pode mexer no catálogo.",
  nome_vazio: "O nome não pode ficar vazio.",
  sku_nao_encontrado: "Produto não encontrado.",
  url_vazia: "A imagem veio sem endereço.",
  imagem_nao_encontrada: "Essa imagem já tinha saído.",
  ordem_invalida: "A ordem é um número a partir de 0.",
  sem_fotos_proprias: "Esta conta ou anúncio usa as fotos de cima. Clique em \"Usar fotos próprias\" antes de adicionar.",
  sem_fotos_para_copiar: "Não há fotos para copiar. Adicione as fotos padrão primeiro.",
  escopo_invalido: "Escolha uma conta ou um anúncio.",
};

// ------------------------------------------------------------ categoria

export type NoCategoria = { id: string; nome: string; folha: boolean };

export async function filhosDaCategoria(pai: string | null): Promise<NoCategoria[]> {
  const supabase = await criarClienteServidor();
  const q = supabase.from("ml_categorias").select("id, nome, folha").order("nome");
  const { data } = pai ? await q.eq("pai_id", pai) : await q.is("pai_id", null);
  return (data ?? []) as NoCategoria[];
}

export async function caminhoDaCategoria(id: string): Promise<{ id: string; nome: string }[]> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("caminho_categoria_ml", { p_id: id });
  return ((data ?? []) as { id: string; nome: string }[]).map((c) => ({ id: c.id, nome: c.nome }));
}

export async function preverCategoria(titulo: string) {
  const r = await preverPeloTitulo(titulo);
  if (!r.ok) return r;
  const comCaminho = await Promise.all(
    r.sugestoes.map(async (s) => ({ ...s, caminho: (await caminhoDaCategoria(s.categoria_id)).map((c) => c.nome) })),
  );
  return { ok: true as const, sugestoes: comCaminho };
}

/** Reimportar: a categoria que os anúncios deste produto mais usam no ML. */
export async function categoriaDosAnuncios(skuId: string): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("anuncios").select("categoria_id, vendidos").eq("sku_id", skuId);
  const conta = new Map<string, number>();
  for (const a of (data ?? []) as { categoria_id: string | null }[]) {
    if (a.categoria_id) conta.set(a.categoria_id, (conta.get(a.categoria_id) ?? 0) + 1);
  }
  return [...conta.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
}

export async function lerFicha(categoriaId: string): Promise<{ ok: true; atributos: AtributoML[] } | { ok: false; erro: string }> {
  return lerAtributosML(categoriaId);
}

// ------------------------------------------------------------ imagens

type Resposta = { ok: boolean; motivo: string; mensagem?: string };

async function chamar(skuId: string, fn: string, args: Record<string, unknown>): Promise<Resposta> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, motivo: "erro", mensagem: error.message };
  const r = (Array.isArray(data) ? data[0] : data) as { ok: boolean; motivo: string } | null;
  revalidatePath(`/catalogo/${skuId}`);
  if (!r?.ok) return { ok: false, motivo: r?.motivo ?? "erro", mensagem: FALHAS[r?.motivo ?? ""] ?? r?.motivo };
  return { ok: true, motivo: r.motivo };
}

export async function registrarImagem(skuId: string, url: string, contaId: string | null, anuncioId: string | null) {
  return chamar(skuId, "adicionar_imagem_produto", { p_sku_id: skuId, p_url: url, p_conta_id: contaId, p_anuncio_id: anuncioId });
}
export async function removerImagem(skuId: string, imagemId: string) {
  return chamar(skuId, "remover_imagem_produto", { p_imagem_id: imagemId });
}
export async function mudarOrdem(skuId: string, imagemId: string, ordem: number) {
  return chamar(skuId, "mudar_ordem_imagem", { p_imagem_id: imagemId, p_ordem: ordem });
}
export async function usarFotosProprias(skuId: string, contaId: string | null, anuncioId: string | null) {
  return chamar(skuId, "usar_fotos_proprias", { p_sku_id: skuId, p_conta_id: contaId, p_anuncio_id: anuncioId });
}
export async function voltarFotosPadrao(skuId: string, contaId: string | null, anuncioId: string | null) {
  return chamar(skuId, "voltar_fotos_padrao", { p_sku_id: skuId, p_conta_id: contaId, p_anuncio_id: anuncioId });
}
export async function mandarFotosParaTodas(skuId: string) {
  return chamar(skuId, "mandar_fotos_para_todas", { p_sku_id: skuId });
}

// ------------------------------------------------------------ anúncios no ML

export type ResultadoAnuncio = { anuncio_id: string | null; ok: boolean; motivo: string; status_novo: string | null };

const MOTIVOS_ANUNCIO: Record<string, string> = {
  sem_permissao: "Seu perfil não pode mexer no catálogo.",
  ja_estava: "já estava assim",
  finalizado_nao_muda: "está finalizado; o ML não deixa pausar nem ativar",
  anuncio_desconhecido: "anúncio que o ZYNTRA não conhece",
  mais_de_50: "Marque no máximo 50 anúncios por vez.",
  nenhum_anuncio: "Marque ao menos um anúncio.",
  sem_conexao: "a conta não está conectada",
  precisa_reconectar: "a conta precisa ser reconectada na Integração",
  escrita_desligada: "escrita no ML desligada enquanto a Lexos estiver ativa",
};

/** Pausar, ativar, excluir (finalizar) ou atualizar, nos anúncios marcados. */
export async function agirEmAnuncios(
  skuId: string,
  ids: string[],
  acao: "pausar" | "ativar" | "excluir" | "atualizar",
): Promise<ResultadoAnuncio[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("agir_em_anuncios", { p_anuncios: ids, p_acao: acao });
  revalidatePath(`/catalogo/${skuId}`);
  if (error) return [{ anuncio_id: null, ok: false, motivo: error.message, status_novo: null }];
  return ((data ?? []) as ResultadoAnuncio[]).map((r) => ({ ...r, motivo: MOTIVOS_ANUNCIO[r.motivo] ?? r.motivo }));
}

// ------------------------------------------------------------ editar anúncio

export type ItemML = {
  id: string;
  title: string;
  category_id: string;
  price: number;
  original_price: number | null;
  available_quantity: number;
  sold_quantity: number;
  listing_type_id: string;
  status: string;
  catalog_listing?: boolean;
  shipping?: { mode?: string; free_shipping?: boolean; local_pick_up?: boolean; logistic_type?: string };
  attributes?: { id: string; name: string; value_id: string | null; value_name: string | null; values?: { id: string | null; name: string | null; struct?: { number: number; unit: string } | null }[] }[];
};

export type LeituraAnuncio =
  | { ok: true; item: ItemML; sincronia: "total" | "estoque_preco" | "nenhuma"; pendente: number | null; caminho: string[] }
  | { ok: false; erro: string };

/** Abre o painel com o anúncio como está no ML agora. */
export async function lerAnuncio(anuncioId: string): Promise<LeituraAnuncio> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("ler_anuncio_ml", { p_anuncio_id: anuncioId });
  if (error) return { ok: false, erro: error.message };
  const r = (Array.isArray(data) ? data[0] : data) as
    | { ok: boolean; motivo: string; item: ItemML; sincronia: "total" | "estoque_preco" | "nenhuma"; preco_pendente: number | null }
    | null;
  if (!r?.ok) return { ok: false, erro: MOTIVOS_ANUNCIO[r?.motivo ?? ""] ?? r?.motivo ?? "sem resposta" };
  const caminho = (await caminhoDaCategoria(r.item.category_id)).map((c) => c.nome);
  return { ok: true, item: r.item, sincronia: r.sincronia, pendente: r.preco_pendente, caminho };
}

export type ParteEditada = { parte: string; ok: boolean; motivo: string };

/**
 * Salva o painel: só o que mudou vai ao ML. Atributo mudado também fica no
 * produto, porque atributo é informação do produto.
 */
export async function editarAnuncio(
  skuId: string,
  anuncioId: string,
  mudancas: Record<string, unknown>,
  fichaDoProduto: unknown[],
): Promise<ParteEditada[]> {
  const supabase = await criarClienteServidor();
  const saida: ParteEditada[] = [];
  if (fichaDoProduto.length) {
    const { data, error } = await supabase.rpc("salvar_ficha_tecnica", { p_sku_id: skuId, p_atributos: fichaDoProduto });
    const r = (Array.isArray(data) ? data[0] : data) as { ok: boolean; motivo: string } | null;
    saida.push({ parte: "produto", ok: !error && !!r?.ok, motivo: error?.message ?? (r?.ok ? "ok" : (r?.motivo ?? "erro")) });
  }
  if (Object.keys(mudancas).length) {
    const { data, error } = await supabase.rpc("editar_anuncio_ml", { p_anuncio_id: anuncioId, p: mudancas });
    if (error) saida.push({ parte: "anuncio", ok: false, motivo: error.message });
    else saida.push(...((data ?? []) as ParteEditada[]));
  }
  revalidatePath(`/catalogo/${skuId}`);
  return saida;
}

// ------------------------------------------------------------ rascunhos e publicação

const MOTIVOS_PUBLICAR: Record<string, string> = {
  produto_sem_categoria: "o produto está sem categoria (aba Conteúdo)",
  sem_preco: "sem preço",
  sem_estoque: "sem estoque — ponha a quantidade no passo Preço do editar",
  sem_fotos: "o produto está sem fotos (aba Imagens)",
  ml_nao_deu_a_ficha: "o ML não respondeu a ficha da categoria; tente de novo",
  rascunho_nao_encontrado: "rascunho não encontrado",
  mais_de_20: "Marque no máximo 20 por vez.",
  valido: "o ML conferiu e aceita",
  ok: "publicado",
  publicado_sem_descricao: "publicado, mas o ML recusou a descrição",
  titulo_vazio: "título vazio",
  conta_desconhecida: "conta desconhecida",
};
const motivoPublicar = (m: string) =>
  MOTIVOS_PUBLICAR[m] ?? (m.startsWith("valido; avisos do ML: ") ? `o ML conferiu e aceita (avisos: ${m.slice(22)})` : (MOTIVOS_ANUNCIO[m] ?? m));

export type ResultadoRascunho = { id: string | null; ok: boolean; motivo: string; anuncio_id?: string | null };

export async function adicionarRascunhos(skuId: string, contas: string[]): Promise<ResultadoRascunho[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("adicionar_rascunhos", { p_sku_id: skuId, p_contas: contas });
  revalidatePath(`/catalogo/${skuId}`);
  if (error) return [{ id: null, ok: false, motivo: error.message }];
  return ((data ?? []) as { conta_id: string; ok: boolean; motivo: string }[]).map((r) => ({ id: r.conta_id, ok: r.ok, motivo: motivoPublicar(r.motivo) }));
}

export async function publicarRascunhos(skuId: string, ids: string[], soConferir: boolean): Promise<ResultadoRascunho[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = soConferir
    ? await supabase.rpc("validar_rascunhos", { p_ids: ids })
    : await supabase.rpc("publicar_rascunhos", { p_ids: ids });
  revalidatePath(`/catalogo/${skuId}`);
  if (error) return [{ id: null, ok: false, motivo: error.message }];
  return ((data ?? []) as { rascunho_id: string; ok: boolean; motivo: string; anuncio_id?: string }[]).map((r) => ({
    id: r.rascunho_id,
    ok: r.ok,
    motivo: motivoPublicar(r.motivo),
    anuncio_id: r.anuncio_id ?? null,
  }));
}

export async function excluirRascunhos(skuId: string, ids: string[]): Promise<ResultadoRascunho[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("excluir_rascunhos", { p_ids: ids });
  revalidatePath(`/catalogo/${skuId}`);
  if (error) return [{ id: null, ok: false, motivo: error.message }];
  return ((data ?? []) as { rascunho_id: string; ok: boolean; motivo: string }[]).map((r) => ({ id: r.rascunho_id, ok: r.ok, motivo: "rascunho apagado" }));
}

export async function desvincularAnuncios(skuId: string, ids: string[]): Promise<ResultadoRascunho[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("desvincular_anuncios", { p_anuncios: ids });
  revalidatePath(`/catalogo/${skuId}`);
  if (error) return [{ id: null, ok: false, motivo: error.message }];
  return ((data ?? []) as { anuncio_id: string; ok: boolean; motivo: string }[]).map((r) => ({ id: r.anuncio_id, ok: r.ok, motivo: MOTIVOS_ANUNCIO[r.motivo] ?? r.motivo }));
}

/** O rascunho no mesmo formato do anúncio, para o mesmo editar de quatro passos. */
export async function lerRascunho(id: string): Promise<LeituraAnuncio> {
  const supabase = await criarClienteServidor();
  const { data: r } = await supabase
    .from("anuncio_rascunhos")
    .select("id, sku_id, titulo, preco, estoque, tipo_anuncio, frete_gratis, retirada, sincronia")
    .eq("id", id)
    .maybeSingle();
  if (!r) return { ok: false, erro: "rascunho não encontrado" };
  const { data: s } = await supabase.from("skus").select("categoria_ml_id").eq("id", r.sku_id).maybeSingle();
  if (!s?.categoria_ml_id) return { ok: false, erro: "o produto está sem categoria — escolha na aba Conteúdo e salve" };
  const { data: cod } = await supabase.from("sku_codigos_barras").select("codigo").eq("sku_id", r.sku_id).order("principal", { ascending: false }).limit(1);
  const ean = (cod ?? [])[0]?.codigo ?? null;
  const item: ItemML = {
    id: r.id,
    title: r.titulo,
    category_id: s.categoria_ml_id,
    price: Number(r.preco ?? 0),
    original_price: null,
    available_quantity: r.estoque ?? 0,
    sold_quantity: 0,
    listing_type_id: r.tipo_anuncio,
    status: "rascunho",
    shipping: { mode: "me2", free_shipping: r.frete_gratis, local_pick_up: r.retirada },
    attributes: ean ? [{ id: "GTIN", name: "Código universal de produto", value_id: null, value_name: ean }] : [],
  };
  const caminho = (await caminhoDaCategoria(s.categoria_ml_id)).map((c) => c.nome);
  return { ok: true, item, sincronia: r.sincronia, pendente: null, caminho };
}

/** Salva o rascunho; atributo mudado vai para o produto. */
export async function editarRascunho(
  skuId: string,
  id: string,
  mudancas: Record<string, unknown>,
  fichaDoProduto: unknown[],
): Promise<ParteEditada[]> {
  const supabase = await criarClienteServidor();
  const saida: ParteEditada[] = [];
  if (fichaDoProduto.length) {
    const { data, error } = await supabase.rpc("salvar_ficha_tecnica", { p_sku_id: skuId, p_atributos: fichaDoProduto });
    const r = (Array.isArray(data) ? data[0] : data) as { ok: boolean; motivo: string } | null;
    saida.push({ parte: "produto", ok: !error && !!r?.ok, motivo: error?.message ?? (r?.ok ? "ok" : (r?.motivo ?? "erro")) });
  }
  const { atributos: _a, ...resto } = mudancas;
  void _a;
  if (Object.keys(resto).length) {
    const { data, error } = await supabase.rpc("salvar_rascunho", { p_id: id, p: resto });
    if (error) saida.push({ parte: "rascunho", ok: false, motivo: error.message });
    else saida.push(...((data ?? []) as ParteEditada[]));
  }
  revalidatePath(`/catalogo/${skuId}`);
  return saida;
}
