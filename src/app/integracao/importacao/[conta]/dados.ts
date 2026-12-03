import { criarClienteServidor } from "@/lib/supabase/server";

export type Situacao = "ok" | "erro" | "fila" | "aviso";

export type LinhaImportacao = {
  id: string;
  sku: string;
  titulo: string;
  tipo: "simples" | "com variação";
  lido_em: string | null;
  status_ml: string;
  situacao: Situacao;
  retorno: string;
};

export type Varredura = {
  iniciada_em: string | null;
  terminada_em: string | null;
  lidos: number;
  total: number | null;
  ultimo_erro: string | null;
  quem: string | null;
};

type Bruto = {
  id: string;
  sku_id: string | null;
  sku_informado: string | null;
  titulo: string;
  status: string;
  logistica: string | null;
  tem_variacoes: boolean | null;
  desvinculado: boolean;
  lido_em: string | null;
  skus: { codigo: string } | null;
};

/** O banco entrega no máximo 1.000 linhas por vez: lê em páginas até o fim. */
async function tudo(pagina: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null }>): Promise<{ data: unknown[] }> {
  const saida: unknown[] = [];
  for (let de = 0; de < 50000; de += 1000) {
    const { data } = await pagina(de, de + 999);
    saida.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: saida };
}

/**
 * A importação de uma conta: o estado da última rodada e cada anúncio com o
 * Status e o Retorno da grade, como na Lexos.
 */
export async function lerImportacao(contaId: string) {
  const supabase = await criarClienteServidor();
  const [{ data: conta }, { data: v }, { data: brutos }, { data: vars }] = await Promise.all([
    supabase.from("contas").select("id, apelido, situacao").eq("id", contaId).maybeSingle(),
    supabase.from("varreduras_anuncios").select("iniciada_em, terminada_em, lidos, total, ultimo_erro, iniciada_por").eq("conta_id", contaId).maybeSingle(),
    tudo((de, ate) =>
      supabase
        .from("anuncios")
        .select("id, sku_id, sku_informado, titulo, status, logistica, tem_variacoes, desvinculado, lido_em, skus(codigo)")
        .eq("conta_id", contaId)
        .order("lido_em", { ascending: false, nullsFirst: false })
        .order("id")
        .range(de, ate),
    ),
    tudo((de, ate) =>
      supabase.from("anuncio_variacoes").select("anuncio_id, sku_id, anuncios!inner(conta_id)").eq("anuncios.conta_id", contaId).order("anuncio_id").order("variacao_id").range(de, ate),
    ),
  ]);
  if (!conta) return null;

  let quem: string | null = null;
  const iniciadaPor = (v as { iniciada_por: string | null } | null)?.iniciada_por;
  if (iniciadaPor) {
    const { data: p } = await supabase.from("perfis").select("nome").eq("id", iniciadaPor).maybeSingle();
    quem = (p as { nome: string | null } | null)?.nome ?? null;
  }
  const varredura: Varredura | null = v
    ? { ...(v as Omit<Varredura, "quem">), quem }
    : null;
  const rodando = !!varredura?.iniciada_em && !varredura.terminada_em;
  const inicio = varredura?.iniciada_em ? new Date(varredura.iniciada_em).getTime() : null;

  // Variações: quantas ligaram e quantas não.
  const porAnuncio = new Map<string, { ligadas: number; soltas: number }>();
  for (const x of (vars ?? []) as { anuncio_id: string; sku_id: string | null }[]) {
    const c = porAnuncio.get(x.anuncio_id) ?? { ligadas: 0, soltas: 0 };
    if (x.sku_id) c.ligadas++;
    else c.soltas++;
    porAnuncio.set(x.anuncio_id, c);
  }

  const linhas: LinhaImportacao[] = ((brutos ?? []) as unknown as Bruto[]).map((a) => {
    const va = porAnuncio.get(a.id) ?? { ligadas: 0, soltas: 0 };
    const lidoAntes = inicio !== null && (!a.lido_em || new Date(a.lido_em).getTime() < inicio);
    const ligado = !!a.sku_id || va.ligadas > 0;
    let situacao: Situacao = "ok";
    let retorno = "";
    if (rodando && lidoAntes) {
      situacao = "fila";
      retorno = "Ainda não lido nesta importação.";
    } else if (!rodando && lidoAntes) {
      situacao = "erro";
      retorno = "O anúncio não veio na última importação: foi apagado no ML ou saiu desta conta.";
    } else if (a.desvinculado) {
      situacao = "aviso";
      retorno = "Desvinculado no ZYNTRA: não liga a nenhum produto.";
    } else if (!ligado) {
      situacao = "erro";
      retorno = a.sku_informado
        ? `O SKU "${a.sku_informado}" do anúncio não existe no catálogo do ZYNTRA.`
        : "O anúncio não tem SKU no Mercado Livre.";
    } else if (a.logistica === "fulfillment") {
      situacao = "aviso";
      retorno = "Anúncio no Full: o ML estoca e despacha, fica fora da expedição.";
    } else if (a.tem_variacoes && va.soltas > 0) {
      situacao = "aviso";
      retorno = `${va.soltas} ${va.soltas === 1 ? "variação" : "variações"} com SKU que não existe no catálogo; as outras ligaram.`;
    }
    return {
      id: a.id,
      sku: a.skus?.codigo ?? a.sku_informado ?? "",
      titulo: a.titulo,
      tipo: a.tem_variacoes ? "com variação" : "simples",
      lido_em: a.lido_em,
      status_ml: a.status,
      situacao,
      retorno,
    };
  });

  return { conta: conta as { id: string; apelido: string; situacao: string }, varredura, rodando, linhas };
}

export function dataHora(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
