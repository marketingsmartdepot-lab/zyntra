import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Casca } from "@/components/casca";
import { Botao } from "@/components/botao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { NOME_DO_TIPO } from "../../saldo";
import { lancarNoEstoque } from "../../acoes";

export const metadata = { title: "Estoque do produto — ZYNTRA" };

const FALHAS: Record<string, string> = {
  sem_permissao: "Seu perfil não pode lançar no estoque.",
  tipo_invalido: "Escolha Entrada, Saída ou Balanço.",
  quantidade_invalida: "A quantidade precisa ser um número inteiro. Entrada e saída não aceitam zero.",
  observacao_obrigatoria: "Escreva a observação: é ela que explica, para sempre, por que o saldo mudou.",
  sku_nao_encontrado: "Produto não encontrado.",
  sem_pool_de_estoque: "Não há galpão cadastrado.",
};

/**
 * O estoque do produto — o que o cubinho abre, como no Bling.
 *
 * Os lançamentos são a razão daquele produto, do mais novo para o mais
 * antigo. O painel do lado tem o "Incluir lançamento": Entrada, Saída ou
 * Balanço. Balanço diz quanto tem agora e o ZYNTRA lança a diferença.
 */
export default async function EstoqueDoProduto({
  params,
  searchParams,
}: {
  params: Promise<{ sku: string }>;
  searchParams: Promise<{ falha?: string; feito?: string; lancado?: string; saldo?: string; aberto?: string }>;
}) {
  const { sku } = await params;
  const q = await searchParams;

  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?destino=/estoque/${sku}/lancamentos`);

  const [{ data: produto }, { data: movs }, { data: pool }, pode] = await Promise.all([
    supabase.from("skus").select("id, codigo, descricao").eq("id", sku).maybeSingle(),
    supabase
      .from("estoque_movimentos")
      .select("id, tipo, quantidade, posicao, motivo, origem_texto, criado_em, perfis:criado_por ( nome )")
      .eq("sku_id", sku)
      .order("criado_em", { ascending: false })
      .limit(300),
    supabase.from("pools_estoque").select("nome").eq("ativo", true).order("criado_em").limit(1).maybeSingle(),
    permissoesDeAgora(),
  ]);
  if (!produto) notFound();

  const p = produto as { id: string; codigo: string; descricao: string };
  const lista = (movs ?? []) as unknown as {
    id: string; tipo: string; quantidade: number; posicao: string | null; motivo: string | null;
    origem_texto: string | null; criado_em: string; perfis: { nome: string | null } | null;
  }[];
  const entradas = lista.filter((m) => m.quantidade > 0).reduce((s, m) => s + m.quantidade, 0);
  const saidas = Math.abs(lista.filter((m) => m.quantidade < 0).reduce((s, m) => s + m.quantidade, 0));
  const saldo = entradas - saidas;
  const deposito = (pool as { nome: string } | null)?.nome ?? "Galpão";
  const podeLancar = pode.has("mexer_estoque");
  const lancar = lancarNoEstoque.bind(null, p.id);

  const aviso = q.feito
    ? q.feito === "sem_diferenca"
      ? `O balanço bateu com o saldo (${q.saldo}). Nada foi lançado.`
      : `Lançado ${Number(q.lancado) > 0 ? "+" : ""}${q.lancado}. Saldo agora: ${q.saldo}.`
    : null;
  const falha = q.falha ? (q.falha.startsWith("erro:") ? `Não deu certo: ${q.falha.slice(5)}` : FALHAS[q.falha] ?? "Não foi possível concluir.") : null;

  return (
    <Casca frente="estoque" email={user.email ?? "sem e-mail"}>
      <div className="grid min-h-full grid-cols-1 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap gap-4 text-[12.5px] text-suave">
            <Link href="/estoque">← voltar para o saldo</Link>
            <Link href={`/estoque/${p.id}`}>ficha do produto</Link>
          </div>
          <div className="flex items-baseline gap-[14px]">
            <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Estoque</h1>
            <span className="text-[13px] font-semibold text-ok">{deposito}</span>
          </div>
          <div className="text-[13px] font-semibold text-ok">
            <span className="font-mono">{p.codigo}</span> · {p.descricao}
          </div>

          {aviso && <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[12.5px] font-semibold text-ok">{aviso}</p>}
          {falha && <p className="m-0 rounded-[9px] border border-critico-linha bg-critico-bg px-4 py-3 text-[12.5px] font-semibold text-critico">{falha}</p>}

          <div className="border-b border-linha">
            <span className="inline-block border-b-2 border-ok px-[2px] py-2 text-[13px] font-semibold text-ok">Lançamentos</span>
          </div>

          {lista.length === 0 ? (
            <div className="py-12 text-center">
              <p className="m-0 text-[14px] font-semibold text-ok">Sem lançamentos de estoque</p>
              <p className="m-0 mt-1 text-[12.5px] text-suave">Comece incluindo um lançamento ao lado.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[9px] border border-linha bg-superficie">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    {["Data", "Tipo", "Quantidade", "Observação", "Vão", "Por"].map((c, i) => (
                      <th key={c} className={`whitespace-nowrap border-b border-linha bg-fundo px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave ${i === 2 ? "text-right" : "text-left"}`}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lista.map((m) => (
                    <tr key={m.id}>
                      <td className="border-b border-linha-suave px-3 py-[9px] font-mono text-[11.5px] text-suave">
                        {new Date(m.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-[9px] text-[12.5px]">{NOME_DO_TIPO[m.tipo] ?? m.tipo}</td>
                      <td className={`border-b border-linha-suave px-3 py-[9px] text-right font-mono text-[13px] font-semibold tabular-nums ${m.quantidade > 0 ? "text-ok" : "text-critico"}`}>
                        {m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-[9px] text-[12px] text-suave">{m.motivo ?? m.origem_texto ?? "—"}</td>
                      <td className="border-b border-linha-suave px-3 py-[9px] font-mono text-[11px]">{m.posicao ?? "—"}</td>
                      <td className="border-b border-linha-suave px-3 py-[9px] text-[12px]">{m.perfis?.nome ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-3 border-l border-linha bg-superficie p-4">
          {podeLancar ? (
            <details open={!!q.aberto || lista.length === 0} className="rounded-[9px] border border-linha">
              <summary className="cursor-pointer list-none rounded-[8px] bg-ok px-3 py-[9px] text-center text-[13px] font-semibold text-superficie">
                + Incluir lançamento
              </summary>
              <form action={lancar} className="flex flex-col gap-3 p-3">
                <label className="flex flex-col gap-[5px]">
                  <span className="text-[12px] font-semibold">Tipo <span className="text-critico">*</span></span>
                  <select name="tipo" defaultValue="entrada" className="rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]">
                    <option value="entrada">Entrada</option>
                    <option value="saida">Saída</option>
                    <option value="balanco">Balanço</option>
                  </select>
                </label>
                <label className="flex flex-col gap-[5px]">
                  <span className="text-[12px] font-semibold">Quantidade <span className="text-critico">*</span></span>
                  <input name="quantidade" inputMode="numeric" className="rounded-lg border border-linha px-3 py-[8px] font-mono text-[13px]" />
                </label>
                <label className="flex flex-col gap-[5px]">
                  <span className="text-[12px] font-semibold">Observação <span className="text-critico">*</span></span>
                  <textarea name="observacao" rows={3} className="rounded-lg border border-linha px-3 py-[8px] text-[13px]" />
                </label>
                <p className="m-0 text-[11.5px] leading-relaxed text-suave">
                  <b className="font-semibold">Balanço</b> é quanto tem agora: o ZYNTRA lança a diferença. O lançamento não volta atrás — erro se conserta com outro lançamento.
                </p>
                <Botao trabalhando="Incluindo…" className="rounded-lg bg-ok px-4 py-[8px] text-[12.5px] font-semibold text-superficie">Incluir</Botao>
              </form>
            </details>
          ) : (
            <p className="m-0 text-[12px] text-suave">Seu perfil só enxerga o estoque.</p>
          )}

          <Total rotulo="Entradas" valor={entradas} />
          <Total rotulo="Saídas" valor={saidas} />
          <Total rotulo="Saldo atual" valor={saldo} />

          <div className="mt-2 text-[13px] font-semibold">Saldos por depósito</div>
          <div className="flex justify-between text-[12px] font-semibold"><span>Depósito</span><span>Saldo</span></div>
          <div className="flex justify-between text-[12px]"><span>{deposito}</span><span className="font-mono">{saldo}</span></div>
        </aside>
      </div>
    </Casca>
  );
}

function Total({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="flex flex-col text-[11.5px] text-suave">
      <span>{rotulo}</span>
      <b className="font-mono text-[16px] font-semibold text-ok">{valor.toLocaleString("pt-BR")}</b>
    </div>
  );
}
