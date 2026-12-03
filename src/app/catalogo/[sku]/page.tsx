import { notFound, redirect } from "next/navigation";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { lerAtributosML } from "./ml";
import { Produto, type DadosProduto } from "./produto";
import { Imagens, type ContaFotos, type Imagem, type Propria } from "./imagens";
import { Anuncios, type LinhaAnuncio, type LinhaRascunho } from "./anuncios";
import type { EstadoFicha, Valor } from "./ficha";

export const metadata = { title: "Produto — Catálogo — ZYNTRA" };

const COLUNAS =
  "id, codigo, descricao, formato, preco_venda, unidade, peso_liquido_g, profundidade_cm, largura_cm, altura_cm, peso_bruto_g, " +
  "embalagem_altura_cm, embalagem_largura_cm, embalagem_comprimento_cm, capacidade_embalagem, video_url, modelo, marca, condicao, " +
  "voltagem, garantia_valor, garantia_unidade, tipo_garantia, descricao_longa, descricao_resumida, descricao_marketplace, ncm, cest, " +
  "origem, aliq_importacao, aliq_nacional, aliq_estadual, aliq_municipal, bc_icms_st_retido, icms_st_retido, icms_substituto, " +
  "codigo_anvisa, preco_maximo_consumidor, meta_title, meta_description, categoria_ml_id";

const COLUNAS_ANUNCIO =
  "id, conta_id, titulo, categoria_id, status, sub_status, preco, estoque, vendidos, tipo_anuncio, catalogo, frete_modo, logistica, foto_url, permalink, tem_variacoes";

type Anuncio = Omit<LinhaAnuncio, "conta" | "categoria" | "origem_fotos"> & { conta_id: string; categoria_id: string | null };

/**
 * A página do produto no Catálogo, na estrutura da Lexos: Conteúdo, Descrição,
 * Imposto, SEO, Imagens, Ficha técnica e Anúncios. Abre no clique do SKU ou
 * do nome, na lista do Catálogo.
 */
export default async function PaginaDoProduto({
  params,
  searchParams,
}: {
  params: Promise<{ sku: string }>;
  searchParams: Promise<{ aba?: string }>;
}) {
  const { sku } = await params;
  const q = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(sku)) notFound();

  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?destino=/catalogo/${sku}`);

  const [{ data: produto }, { data: saldo }, { data: codigos }, { data: padrao }, { data: proprias }, { data: atributos }, { data: diretos }, { data: variacoes }, { data: contas }, { data: varreduras }, pode] =
    await Promise.all([
      supabase.from("skus").select(COLUNAS).eq("id", sku).maybeSingle(),
      supabase.from("estoque_saldos").select("em_estoque").eq("sku_id", sku).maybeSingle(),
      supabase.from("sku_codigos_barras").select("codigo, principal").eq("sku_id", sku).order("principal", { ascending: false }).order("criado_em").limit(1),
      supabase.from("sku_imagens").select("id, ordem, url").eq("sku_id", sku).order("ordem"),
      supabase.from("sku_imagens_proprias").select("id, ordem, url, conta_id, anuncio_id").eq("sku_id", sku).order("ordem"),
      supabase.from("sku_atributos_ml").select("atributo_id, valor_id, valor_nome, unidade, nao_se_aplica").eq("sku_id", sku),
      supabase.from("anuncios").select(COLUNAS_ANUNCIO).eq("sku_id", sku),
      supabase.from("anuncio_variacoes").select("anuncio_id").eq("sku_id", sku),
      supabase.from("contas").select("id, apelido, canais!inner(slug)").eq("canais.slug", "mercado_livre").order("apelido"),
      supabase.from("varreduras_anuncios").select("conta_id, lidos, total, terminada_em"),
      permissoesDeAgora(),
    ]);
  const { data: rascunhosData } = await supabase
    .from("anuncio_rascunhos")
    .select("id, conta_id, titulo, preco, estoque, tipo_anuncio, ultimo_erro")
    .eq("sku_id", sku)
    .order("criado_em");

  if (!produto) notFound();
  const p = produto as unknown as DadosProduto & { categoria_ml_id: string | null };

  // Anúncios: os do SKU e os que têm o SKU numa variação.
  const idsDiretos = new Set(((diretos ?? []) as unknown as Anuncio[]).map((a) => a.id));
  const faltam = [...new Set(((variacoes ?? []) as { anuncio_id: string }[]).map((v) => v.anuncio_id))].filter((i) => !idsDiretos.has(i));
  const { data: deVariacao } = faltam.length
    ? await supabase.from("anuncios").select(COLUNAS_ANUNCIO).in("id", faltam)
    : { data: [] };
  const anuncios = [...((diretos ?? []) as unknown as Anuncio[]), ...((deVariacao ?? []) as unknown as Anuncio[])].sort(
    (x, y) => (x.status === "active" ? 0 : 1) - (y.status === "active" ? 0 : 1) || (y.vendidos ?? 0) - (x.vendidos ?? 0),
  );

  // Caminhos das categorias (a do produto e as dos anúncios).
  const cats = [...new Set([p.categoria_ml_id, ...anuncios.map((a) => a.categoria_id)].filter(Boolean) as string[])];
  const caminhos = new Map<string, string[]>();
  await Promise.all(
    cats.map(async (c) => {
      const { data } = await supabase.rpc("caminho_categoria_ml", { p_id: c });
      caminhos.set(c, ((data ?? []) as { nome: string }[]).map((x) => x.nome));
    }),
  );

  // Ficha técnica: lida do ML para a categoria do produto.
  let ficha: EstadoFicha = { tipo: "sem_categoria" };
  if (p.categoria_ml_id) {
    const r = await lerAtributosML(p.categoria_ml_id);
    ficha = r.ok ? { tipo: "ok", atributos: r.atributos } : { tipo: "erro", erro: r.erro };
  }
  const valores: Record<string, Valor> = {};
  for (const a of (atributos ?? []) as ({ atributo_id: string } & Valor)[]) {
    valores[a.atributo_id] = { valor_id: a.valor_id, valor_nome: a.valor_nome ?? "", unidade: a.unidade, nao_se_aplica: a.nao_se_aplica };
  }

  const apelido = new Map(((contas ?? []) as { id: string; apelido: string }[]).map((c) => [c.id, c.apelido]));
  const listaProprias = (proprias ?? []) as Propria[];
  const contasComProprias = new Set(listaProprias.map((x) => x.conta_id).filter(Boolean));
  const anunciosComProprias = new Set(listaProprias.map((x) => x.anuncio_id).filter(Boolean));

  const contasFotos: ContaFotos[] = [...new Set(anuncios.map((a) => a.conta_id))].map((c) => ({
    id: c,
    apelido: apelido.get(c) ?? "conta",
    anuncios: anuncios.filter((a) => a.conta_id === c).map((a) => ({ id: a.id, titulo: a.titulo })),
  }));

  const linhas: LinhaAnuncio[] = anuncios.map((a) => ({
    ...a,
    conta: apelido.get(a.conta_id) ?? "conta",
    categoria: a.categoria_id ? (caminhos.get(a.categoria_id) ?? []).join(" > ") || a.categoria_id : null,
    origem_fotos: anunciosComProprias.has(a.id) ? "anuncio" : contasComProprias.has(a.conta_id) ? "conta" : "padrao",
  }));

  const lendo = ((varreduras ?? []) as { conta_id: string; lidos: number; total: number | null; terminada_em: string | null }[]).filter(
    (v) => !v.terminada_em,
  );
  const aviso = lendo.length
    ? `A varredura ainda está lendo os anúncios: ${lendo.map((v) => `${apelido.get(v.conta_id)} ${v.lidos} de ${v.total ?? "?"}`).join(" · ")}. Algum anúncio deste produto pode ainda não aparecer.`
    : null;

  const rascunhos: LinhaRascunho[] = ((rascunhosData ?? []) as (Omit<LinhaRascunho, "conta"> & { conta_id: string })[]).map((r) => ({
    ...r,
    conta: apelido.get(r.conta_id) ?? "conta",
  }));
  const { data: capaData } = await supabase.from("skus").select("foto_url").eq("id", sku).maybeSingle();
  const { data: ligada } = await supabase.rpc("escrita_ml_ligada");

  const ean = ((codigos ?? []) as { codigo: string }[])[0]?.codigo ?? null;
  const podeMexer = pode.has("mexer_catalogo");
  const abas = ["conteudo", "descricao", "imposto", "seo", "imagens", "ficha", "anuncios"] as const;
  const abaInicial = (abas as readonly string[]).includes(q.aba ?? "") ? (q.aba as (typeof abas)[number]) : "conteudo";

  return (
    <Casca frente="catalogo" email={user.email ?? "sem e-mail"}>
      <Produto
        d={{ ...p, ean, estoque: (saldo as { em_estoque: number } | null)?.em_estoque ?? 0 }}
        podeMexer={podeMexer}
        categoriaInicial={{ id: p.categoria_ml_id, caminho: p.categoria_ml_id ? (caminhos.get(p.categoria_ml_id) ?? [p.categoria_ml_id]) : [] }}
        fichaInicial={ficha}
        valoresIniciais={valores}
        abaInicial={abaInicial}
        imagens={<Imagens skuId={p.id} padrao={(padrao ?? []) as Imagem[]} proprias={listaProprias} contas={contasFotos} podeMexer={podeMexer} />}
        anuncios={<Anuncios skuId={p.id} codigo={p.codigo} linhas={linhas} varredura={aviso} podeMexer={podeMexer}
            valoresDoProduto={valores}
            rascunhos={rascunhos}
            contas={[...apelido.entries()].map(([id, a]) => ({ id, apelido: a }))}
            escritaLigada={ligada === true}
            capa={(capaData as { foto_url: string | null } | null)?.foto_url ?? null}
            categoria={p.categoria_ml_id ? (caminhos.get(p.categoria_ml_id) ?? []).join(" > ") : null}
          />}
      />
    </Casca>
  );
}
