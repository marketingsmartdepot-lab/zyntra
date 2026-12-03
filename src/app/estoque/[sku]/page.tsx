import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Casca } from "@/components/casca";
import { Botao } from "@/components/botao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { Historico } from "../saldo";
import { Foto } from "../foto";
import { adicionarCodigo, atualizarProduto, removerCodigo } from "../acoes";

export const metadata = { title: "Produto — Estoque — ZYNTRA" };

const FALHAS: Record<string, string> = {
  sem_permissao: "Seu perfil não pode mexer no produto.",
  descricao_vazia: "A descrição não pode ficar vazia.",
  itens_por_caixa_invalido: "Itens por caixa precisa ser um número inteiro maior que zero.",
  sku_nao_encontrado: "Produto não encontrado.",
  codigo_invalido: "Código de barras tem de 8 a 14 dígitos, só números.",
  ja_cadastrado: "Esse código já está neste produto.",
  codigo_nao_encontrado: "Esse código já tinha saído.",
};

/**
 * A ficha do produto no Estoque: abre no clique do código, na lista do saldo.
 *
 * O que se preenche aqui: descrição, itens por caixa e códigos de barras.
 * Onde está e o histórico são leitura — posição nasce do bipe, saldo nasce
 * dos lançamentos.
 */
export default async function FichaDoProduto({
  params,
  searchParams,
}: {
  params: Promise<{ sku: string }>;
  searchParams: Promise<{ falha?: string; outro?: string; lido?: string; salvo?: string; codigo?: string; criado?: string }>;
}) {
  const { sku } = await params;
  const q = await searchParams;

  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?destino=/estoque/${sku}`);

  const [{ data: produto }, { data: saldo }, { data: codigos }, pode] = await Promise.all([
    supabase.from("skus").select("id, codigo, descricao, foto_url, erp_ref, itens_por_caixa, sincronizado_em").eq("id", sku).maybeSingle(),
    supabase.from("estoque_saldos").select("em_estoque, movimentos, ultimo_movimento, posicoes").eq("sku_id", sku).maybeSingle(),
    supabase.from("sku_codigos_barras").select("id, codigo, principal, criado_em").eq("sku_id", sku).order("principal", { ascending: false }).order("criado_em"),
    permissoesDeAgora(),
  ]);

  if (!produto) notFound();
  const p = produto as {
    id: string; codigo: string; descricao: string; foto_url: string | null; erp_ref: string | null;
    itens_por_caixa: number | null; sincronizado_em: string | null;
  };
  const s = (saldo ?? { em_estoque: 0, movimentos: 0, ultimo_movimento: null, posicoes: null }) as {
    em_estoque: number; movimentos: number; ultimo_movimento: string | null; posicoes: string[] | null;
  };
  const lista = (codigos ?? []) as { id: string; codigo: string; principal: boolean }[];
  const podeMexer = pode.has("mexer_estoque") || pode.has("mexer_catalogo");

  const salvar = atualizarProduto.bind(null, p.id);
  const adicionar = adicionarCodigo.bind(null, p.id);

  const falha = q.falha
    ? q.falha === "codigo_em_outro_produto"
      ? `O código ${q.lido ?? ""} já é do produto ${q.outro ?? ""}. O mesmo código em dois produtos a bancada não sabe qual é.`
      : q.falha.startsWith("erro:")
        ? `Não deu certo: ${q.falha.slice(5)}`
        : FALHAS[q.falha] ?? "Não foi possível concluir."
    : null;

  return (
    <Casca frente="estoque" email={user.email ?? "sem e-mail"}>
      <div className="flex flex-col gap-[14px] p-5">
        <Link href="/estoque" className="text-[12.5px] text-suave">← voltar para o saldo</Link>

        {falha && <p className="m-0 rounded-[9px] border border-critico-linha bg-critico-bg px-4 py-3 text-[12.5px] font-semibold text-critico">{falha}</p>}
        {q.criado && (
          <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[12.5px] text-ok">
            <b className="font-semibold">Produto criado.</b> Já está no Estoque e no Catálogo — é o mesmo produto, não há
            sincronização para esperar. O saldo entra pelo{" "}
            <Link href={`/estoque/${p.id}/lancamentos`} className="font-semibold underline">cubinho</Link> ou pela planilha;
            categoria, ficha técnica e fotos se completam no{" "}
            <Link href={`/catalogo?busca=${encodeURIComponent(p.codigo)}`} className="font-semibold underline">Catálogo</Link>.
          </p>
        )}
        {q.salvo && <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[12.5px] font-semibold text-ok">Salvo.</p>}
        {q.codigo && <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[12.5px] font-semibold text-ok">{q.codigo === "adicionado" ? "Código de barras adicionado." : "Código de barras removido."}</p>}

        <section className="flex flex-wrap gap-[18px] rounded-[11px] border border-linha bg-superficie p-4">
          <Foto src={p.foto_url} tamanho={136} />
          <div className="min-w-[260px] flex-1">
            <h1 className="m-0 text-[19px] font-bold leading-snug tracking-[-0.02em]">{p.descricao}</h1>
            <p className="m-0 mt-[6px] font-mono text-[12px] text-suave">
              {p.codigo}{p.erp_ref ? ` · Bling ${p.erp_ref}` : ""}
            </p>
            <div className="mt-[14px] flex flex-wrap gap-[10px]">
              <Numero rotulo="Em estoque" valor={s.em_estoque} />
              <Numero rotulo="Movimentos" valor={s.movimentos} />
              <Numero rotulo="Último movimento" valor={s.ultimo_movimento ? new Date(s.ultimo_movimento).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—"} pequeno />
            </div>
            <Link href={`/estoque/${p.id}/lancamentos`} className="mt-3 inline-block text-[12.5px] font-semibold text-tinta underline">
              Lançar estoque →
            </Link>
          </div>
        </section>

        <form action={salvar} className="overflow-hidden rounded-[11px] border border-linha bg-superficie">
          <Titulo>O que você preenche aqui</Titulo>
          <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
            <label className="flex flex-col gap-[5px]">
              <span className="text-[11.5px] font-semibold text-suave">Código (SKU) — não se altera</span>
              <input value={p.codigo} readOnly className="rounded-lg border border-linha bg-fundo px-3 py-[9px] font-mono text-[13px] text-suave" />
              <span className="text-[11.5px] leading-relaxed text-suave">É a chave que liga o produto ao Bling, aos anúncios e a cada movimento da razão.</span>
            </label>
            <label className="flex flex-col gap-[5px]">
              <span className="text-[11.5px] font-semibold text-suave">Descrição</span>
              <input name="descricao" defaultValue={p.descricao} disabled={!podeMexer} className="rounded-lg border border-linha bg-superficie px-3 py-[9px] text-[13px]" />
              <span className="text-[11.5px] leading-relaxed text-suave">A sincronização do Bling não sobrescreve a descrição.</span>
            </label>
            <label className="flex flex-col gap-[5px]">
              <span className="text-[11.5px] font-semibold text-suave">Itens por caixa</span>
              <input name="itens_por_caixa" inputMode="numeric" defaultValue={p.itens_por_caixa ?? ""} disabled={!podeMexer} className="w-[160px] rounded-lg border border-linha bg-superficie px-3 py-[9px] font-mono text-[13px]" />
              <span className="text-[11.5px] leading-relaxed text-suave">Entra no recebimento, onde se digita “caixas × por caixa”.</span>
            </label>
          </div>
          {podeMexer && (
            <div className="border-t border-linha-suave bg-fundo px-4 py-3">
              <Botao trabalhando="Salvando…" className="rounded-lg bg-tinta px-4 py-[8px] text-[12.5px] font-semibold text-superficie">Salvar</Botao>
            </div>
          )}
        </form>

        <section className="overflow-hidden rounded-[11px] border border-linha bg-superficie">
          <Titulo>Códigos de barras</Titulo>
          <div className="flex flex-col gap-[7px] p-4">
            {lista.length === 0 && <p className="m-0 text-[12.5px] font-semibold text-critico">Sem nenhum código: a bancada não consegue conferir este produto.</p>}
            {lista.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-[9px] rounded-lg border border-linha px-[10px] py-[7px]">
                <span className="flex-1 font-mono text-[13px]">{c.codigo}</span>
                {c.principal && <span className="rounded-[5px] border border-ok-linha bg-ok-bg px-[7px] py-[2px] text-[10px] font-semibold uppercase tracking-[0.1em] text-ok">Principal</span>}
                {podeMexer && (
                  <form action={removerCodigo.bind(null, p.id, c.id)}>
                    <Botao trabalhando="…" className="text-[12px] text-suave underline">tirar</Botao>
                  </form>
                )}
              </div>
            ))}
            {podeMexer && (
              <form action={adicionar} className="flex flex-wrap items-center gap-2">
                <input name="codigo" inputMode="numeric" placeholder="bipe ou digite outro código" className="w-[260px] max-w-full rounded-lg border border-dashed border-linha px-3 py-[8px] font-mono text-[13px]" />
                <Botao trabalhando="Adicionando…" className="rounded-lg border border-tinta px-3 py-[7px] text-[12px] font-semibold">Adicionar</Botao>
              </form>
            )}
            <p className="m-0 text-[11.5px] leading-relaxed text-suave">
              Mais de um código é normal: a embalagem muda e o galpão tem as duas. A conferência aceita qualquer um da lista.
            </p>
          </div>
        </section>

        <section className="overflow-hidden rounded-[11px] border border-linha bg-superficie">
          <Titulo>Onde está</Titulo>
          <div className="p-4">
            {s.posicoes && s.posicoes.length > 0 ? (
              <div className="flex flex-wrap gap-[6px]">
                {s.posicoes.map((v) => (
                  <span key={v} className="rounded-[5px] border border-linha bg-fundo px-[6px] py-[2px] font-mono text-[11.5px]">{v}</span>
                ))}
              </div>
            ) : (
              <p className="m-0 text-[12.5px] text-suave">Sem posição. A posição nasce do bipe de quem guarda — não se digita aqui.</p>
            )}
          </div>
        </section>

        <Historico skuId={p.id} semFechar />
      </div>
    </Casca>
  );
}

function Titulo({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="m-0 border-b border-linha-suave bg-fundo px-4 py-[10px] text-[11.5px] font-semibold uppercase tracking-[0.1em] text-suave">
      {children}
    </h2>
  );
}

function Numero({ rotulo, valor, pequeno }: { rotulo: string; valor: number | string; pequeno?: boolean }) {
  return (
    <div className="min-w-[104px] rounded-[9px] border border-linha bg-fundo px-[13px] py-[9px]">
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-suave">{rotulo}</div>
      <div className={`mt-[3px] font-mono font-semibold tabular-nums ${pequeno ? "text-[13px]" : "text-[18px]"}`}>{valor}</div>
    </div>
  );
}
