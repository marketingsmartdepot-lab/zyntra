import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Sessenta por página, igual ao Catálogo.
 *
 * Duas listas do mesmo sistema com tamanhos de página diferentes fazem a
 * pessoa recontar a cada tela para saber onde está.
 */
const POR_PAGINA = 60;

type LinhaSaldo = {
  sku_id: string;
  codigo: string;
  descricao: string;
  em_estoque: number;
  movimentos: number;
  ultimo_movimento: string | null;
  posicoes: string[] | null;
};

/**
 * O saldo por SKU, e o histórico de um deles quando escolhido.
 *
 * `em_estoque` vem da view `estoque_saldos`, que soma a razão. Não existe
 * coluna de saldo em lugar nenhum do banco: se esta tela e a razão
 * discordarem, a razão está certa.
 *
 * Mostra 1.494 SKUs, então pagina — e a busca procura por código, descrição e
 * código de barras, porque quem procura tem na mão uma dessas três coisas.
 */
export async function Saldo({
  busca,
  sku,
  pagina,
}: {
  busca?: string;
  sku?: string;
  pagina?: string;
}) {
  const supabase = await criarClienteServidor();
  const termo = (busca ?? "").trim();
  const n = Math.max(Number(pagina ?? 1) || 1, 1);

  let consulta = supabase
    .from("estoque_saldos")
    .select(
      "sku_id, codigo, descricao, em_estoque, movimentos, ultimo_movimento, posicoes",
      { count: "exact" },
    )
    // Quem tem peça primeiro: a pergunta do dia é sobre o que existe, e 1.494
    // SKUs em ordem alfabética começariam com várias páginas de zero.
    .order("em_estoque", { ascending: false })
    .order("codigo");

  if (termo) {
    // Código de barras exige ir pelos SKUs que o têm: a view não o carrega,
    // e carregar um array de EANs por linha pesaria mais que esta consulta.
    const { data: porEan } = await supabase
      .from("sku_codigos_barras")
      .select("sku_id")
      .eq("codigo", termo);

    const ids = (porEan ?? []).map((x) => (x as { sku_id: string }).sku_id);

    consulta = ids.length
      ? consulta.in("sku_id", ids)
      : consulta.or(`codigo.ilike.%${termo}%,descricao.ilike.%${termo}%`);
  }

  const { data, count } = await consulta.range(
    (n - 1) * POR_PAGINA,
    n * POR_PAGINA - 1,
  );

  const linhas = (data ?? []) as LinhaSaldo[];
  const total = count ?? linhas.length;
  const ultima = n * POR_PAGINA >= total;

  const href = (mudanca: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const base: Record<string, string | undefined> = {
      busca: termo || undefined,
      sku: sku || undefined,
      pagina: undefined,
      ...mudanca,
    };
    for (const [k, v] of Object.entries(base)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/estoque?${s}` : "/estoque";
  };

  return (
    <div className="flex flex-1 flex-col">
      <form className="flex flex-wrap items-center gap-3 border-b border-linha px-5 py-3">
        <input
          id="busca-estoque"
          name="busca"
          defaultValue={termo}
          placeholder="código, descrição ou código de barras"
          className="w-[300px] max-w-full rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]"
        />
        <button
          type="submit"
          className="rounded-lg border border-tinta px-4 py-[8px] text-[12.5px] font-semibold text-tinta"
        >
          Procurar
        </button>
        {termo && (
          <Link href="/estoque" className="text-[12.5px] text-suave underline">
            limpar
          </Link>
        )}
        <span className="ml-auto text-[12px] tabular-nums text-suave">
          {total.toLocaleString("pt-BR")} {total === 1 ? "SKU" : "SKUs"}
        </span>
      </form>

      {sku && <Historico skuId={sku} />}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <Cab largura="118px">SKU</Cab>
              <Cab>Produto</Cab>
              <Cab largura="150px">Posições</Cab>
              <Cab largura="110px" direita>
                Em estoque
              </Cab>
              <Cab largura="128px">Último movimento</Cab>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.sku_id} className="hover:bg-fundo">
                <Cel>
                  <Link
                    href={href({ sku: l.sku_id, pagina: String(n) })}
                    className="font-mono text-[12.5px] font-medium text-tinta underline decoration-linha underline-offset-[3px] hover:decoration-tinta"
                  >
                    {l.codigo}
                  </Link>
                </Cel>
                <Cel>
                  <span className="block text-[13px] leading-snug">{l.descricao}</span>
                </Cel>
                <Cel>
                  {l.posicoes && l.posicoes.length > 0 ? (
                    <span className="flex flex-wrap gap-[3px]">
                      {l.posicoes.map((v) => (
                        <span
                          key={v}
                          className="rounded-[5px] border border-linha bg-fundo px-[6px] py-[2px] font-mono text-[11px]"
                        >
                          {v}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-[11.5px] text-suave">sem posição</span>
                  )}
                </Cel>
                <Cel direita>
                  <span
                    className={`font-mono text-[14px] font-medium tabular-nums ${
                      l.em_estoque < 0
                        ? "font-semibold text-critico"
                        : l.em_estoque === 0
                          ? "text-suave"
                          : ""
                    }`}
                  >
                    {l.em_estoque}
                  </span>
                  {l.em_estoque < 0 && (
                    <span className="block text-[11px] font-medium text-critico">
                      negativo — não foi contado
                    </span>
                  )}
                </Cel>
                <Cel>
                  <span className="font-mono text-[11.5px] text-suave">
                    {l.ultimo_movimento
                      ? new Date(l.ultimo_movimento).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        })
                      : "—"}
                  </span>
                </Cel>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > POR_PAGINA && (
        <div className="flex flex-wrap items-center gap-4 border-t border-linha bg-fundo px-5 py-3 text-[12.5px]">
          {n > 1 ? (
            <Link href={href({ pagina: String(n - 1) })} className="font-semibold text-tinta">
              ← anteriores
            </Link>
          ) : (
            <span className="text-linha">← anteriores</span>
          )}

          <span className="tabular-nums text-suave">
            {(n - 1) * POR_PAGINA + 1}–{Math.min(n * POR_PAGINA, total)} de{" "}
            {total.toLocaleString("pt-BR")}
          </span>

          {!ultima ? (
            <Link href={href({ pagina: String(n + 1) })} className="font-semibold text-tinta">
              próximos →
            </Link>
          ) : (
            <span className="text-linha">próximos →</span>
          )}
        </div>
      )}

      {linhas.length === 0 && (
        <div className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="max-w-[48ch] text-center">
            <h2 className="text-[18px] font-bold tracking-[-0.02em]">
              Nenhum SKU encontrado
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-suave">
              A busca procura por código, descrição e código de barras. Produto
              que não existe no catálogo também não tem estoque.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A razão de um SKU: de onde cada peça veio e para onde foi.
 *
 * É a resposta para "por que este SKU está com 184". Com uma coluna de saldo
 * atualizada, essa pergunta não tem resposta; com movimentos, a resposta é
 * esta tabela.
 */
async function Historico({ skuId }: { skuId: string }) {
  const supabase = await criarClienteServidor();

  const [{ data: sku }, { data: movs }] = await Promise.all([
    supabase
      .from("estoque_saldos")
      .select("codigo, descricao, em_estoque")
      .eq("sku_id", skuId)
      .maybeSingle(),
    supabase
      .from("estoque_movimentos")
      .select("id, tipo, quantidade, posicao, motivo, origem_texto, criado_em")
      .eq("sku_id", skuId)
      .order("criado_em", { ascending: true }),
  ]);

  const s = sku as { codigo: string; descricao: string; em_estoque: number } | null;
  const linhas = (movs ?? []) as {
    id: string;
    tipo: string;
    quantidade: number;
    posicao: string | null;
    motivo: string | null;
    origem_texto: string | null;
    criado_em: string;
  }[];

  if (!s) return null;

  let acumulado = 0;

  return (
    <section className="border-b border-linha bg-fundo px-5 py-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">
          <span className="font-mono">{s.codigo}</span>{" "}
          <span className="font-normal text-suave">· {s.descricao}</span>
        </h2>
        <Link href="/estoque" className="text-[12px] text-suave underline">
          fechar
        </Link>
      </div>

      {linhas.length === 0 ? (
        <p className="text-[12.5px] leading-relaxed text-suave">
          Nenhum movimento ainda. Este SKU entra na razão na primeira contagem
          ou no primeiro recebimento.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[8px] border border-linha bg-superficie">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <Cab largura="118px">Quando</Cab>
                <Cab largura="150px">O que foi</Cab>
                <Cab>Por quê</Cab>
                <Cab largura="90px">Vão</Cab>
                <Cab largura="72px" direita>
                  Qtd.
                </Cab>
                <Cab largura="72px" direita>
                  Saldo
                </Cab>
              </tr>
            </thead>
            <tbody>
              {linhas.map((m) => {
                acumulado += m.quantidade;
                return (
                  <tr key={m.id}>
                    <Cel>
                      <span className="font-mono text-[11.5px] text-suave">
                        {new Date(m.criado_em).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        })}
                      </span>
                    </Cel>
                    <Cel>
                      <span className="text-[12.5px]">{NOME_DO_TIPO[m.tipo] ?? m.tipo}</span>
                    </Cel>
                    <Cel>
                      <span className="block text-[12px] leading-snug text-suave">
                        {m.motivo ?? m.origem_texto ?? "—"}
                      </span>
                    </Cel>
                    <Cel>
                      {m.posicao ? (
                        <span className="rounded-[5px] border border-linha bg-fundo px-[6px] py-[2px] font-mono text-[11px]">
                          {m.posicao}
                        </span>
                      ) : (
                        <span className="text-[11px] text-suave">—</span>
                      )}
                    </Cel>
                    <Cel direita>
                      <span
                        className={`font-mono text-[12.5px] font-semibold tabular-nums ${
                          m.quantidade > 0 ? "text-ok" : "text-critico"
                        }`}
                      >
                        {m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade}
                      </span>
                    </Cel>
                    <Cel direita>
                      <span className="font-mono text-[12.5px] tabular-nums">{acumulado}</span>
                    </Cel>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td
                  colSpan={4}
                  className="border-t border-linha bg-fundo px-3 py-2 text-[12.5px] font-semibold"
                >
                  Em estoque hoje
                </td>
                <td className="border-t border-linha bg-fundo px-3 py-2 text-right font-mono text-[12.5px] font-semibold tabular-nums">
                  {s.em_estoque}
                </td>
                <td className="border-t border-linha bg-fundo px-3 py-2 text-right font-mono text-[12.5px] font-semibold tabular-nums">
                  {s.em_estoque}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

/** O nome que a pessoa entende, no lugar do nome do enum. */
export const NOME_DO_TIPO: Record<string, string> = {
  entrada_compra: "Entrada de compra",
  entrada_devolucao: "Entrada por devolução",
  entrada_avulsa: "Entrada avulsa",
  saida_venda: "Saída por venda",
  saida_perda: "Perda ou quebra",
  saida_avulsa: "Saída avulsa",
  ajuste_inventario: "Ajuste de contagem",
  transferencia: "Transferência de vão",
};

function Cab({
  children,
  largura,
  direita,
}: {
  children: React.ReactNode;
  largura?: string;
  direita?: boolean;
}) {
  return (
    <th
      style={largura ? { width: largura } : undefined}
      className={`whitespace-nowrap border-b border-linha bg-fundo px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave ${
        direita ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

function Cel({
  children,
  direita,
}: {
  children: React.ReactNode;
  direita?: boolean;
}) {
  return (
    <td
      className={`border-b border-linha-suave px-3 py-[9px] align-top ${
        direita ? "text-right" : ""
      }`}
    >
      {children}
    </td>
  );
}
