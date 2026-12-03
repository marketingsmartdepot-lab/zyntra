import { permissoesDeAgora } from "@/lib/permissoes";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { FiltroDeData, FiltroDeIntegracao, type ContaDoFiltro } from "./filtros";
import { CORES_CONTAS, GraficoPorDia, PedidosPorHora, Rosca, moeda, numero, type PontoDoDia } from "./graficos";
import { MaisVendidos, type ProdutoDoPainel } from "./mais-vendidos";
import { lerFiltro, resolver } from "./periodo";

export const metadata = { title: "Painel — ZYNTRA" };

const ETAPAS = [
  { etapa: "aberto", rotulo: "Aberto", cor: "bg-critico" },
  { etapa: "faturado", rotulo: "Faturado", cor: "bg-atencao" },
  { etapa: "separar", rotulo: "Separar", cor: "bg-tinta" },
  { etapa: "conferir", rotulo: "Conferir", cor: "bg-tinta" },
  { etapa: "pronto", rotulo: "Pronto pra envio", cor: "bg-ok" },
];

type Dados = {
  tem_comparacao: boolean;
  resumo: { faturamento: number; pedidos: number; unidades: number; faturamento_antes: number; pedidos_antes: number };
  conferidos: number;
  conferidos_antes: number;
  por_dia: PontoDoDia[];
  por_hora: { hora: number; pedidos: number }[];
  por_conta: { id: string; apelido: string; empresa: string | null; vendas: number; pedidos: number; itens: number }[];
  por_empresa: { id: string | null; empresa: string | null; razao: string | null; contas: string[]; vendas: number; pedidos: number; itens: number }[];
  por_categoria: { categoria: string; sem: boolean; vendas: number }[];
  produtos: ProdutoDoPainel[];
  esteira: Record<string, number>;
  prazos: { atrasados: number; vencendo_em_2h: number; vencendo_hoje: number };
};

type Bancada = { divergencias_abertas: number; agentes_offline: number };

export default async function PaginaPainel({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; contas?: string }>;
}) {
  const supabase = await criarClienteServidor();

  // Quem não tem "Valores e custos" vê pedidos, unidades e etapas; o dinheiro
  // simplesmente não aparece.
  const veValores = (await permissoesDeAgora()).has("ver_valores");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar?destino=/painel");

  const { data: textoData, contas: textoContas } = await searchParams;
  const filtro = lerFiltro(textoData);
  const periodo = resolver(filtro);
  const escolhidas = (textoContas ?? "").split(",").map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s));

  const argumentos = {
    p_de: periodo.de,
    p_ate: periodo.ate,
    p_contas: escolhidas,
    p_excluir: periodo.excluir,
  };
  const [{ data: bruto, error }, { data: enviadosBruto }, { data: contasBrutas }, { data: bancada }] = await Promise.all([
    supabase.rpc("painel_dados", argumentos),
    supabase.rpc("painel_enviados", argumentos),
    supabase.from("contas").select("id, apelido, canais ( nome )").order("apelido"),
    supabase.from("painel_bancada").select("*").maybeSingle(),
  ]);

  const d = bruto as Dados | null;
  const enviados = (enviadosBruto as { enviados: number; enviados_antes: number } | null) ?? { enviados: 0, enviados_antes: 0 };
  const contas: ContaDoFiltro[] = ((contasBrutas ?? []) as unknown as { id: string; apelido: string; canais: { nome: string } | null }[]).map((c) => ({
    id: c.id,
    rotulo: `${c.canais?.nome ?? "Canal"} - ${c.apelido}`,
  }));
  const b = bancada as Bancada | null;

  const r = d?.resumo ?? { faturamento: 0, pedidos: 0, unidades: 0, faturamento_antes: 0, pedidos_antes: 0 };
  const ticket = r.pedidos > 0 ? Number(r.faturamento) / r.pedidos : 0;
  const ticketAntes = r.pedidos_antes > 0 ? Number(r.faturamento_antes) / r.pedidos_antes : 0;
  const cmp = Boolean(d?.tem_comparacao);

  const esteira = d?.esteira ?? {};
  const maiorEtapa = Math.max(1, ...ETAPAS.map((e) => esteira[e.etapa] ?? 0));
  const prazos = d?.prazos ?? { atrasados: 0, vencendo_em_2h: 0, vencendo_hoje: 0 };

  // A faixa de alerta só existe quando há o que resolver.
  const alertas: string[] = [];
  const parados = esteira.aberto ?? 0;
  if (parados > 0) alertas.push(`${parados} ${parados === 1 ? "pedido parado" : "pedidos parados"} em Aberto`);
  if ((b?.divergencias_abertas ?? 0) > 0)
    alertas.push(`${b?.divergencias_abertas} ${b?.divergencias_abertas === 1 ? "divergência esperando" : "divergências esperando"} líder`);
  if ((b?.agentes_offline ?? 0) > 0)
    alertas.push(`${b?.agentes_offline} ${b?.agentes_offline === 1 ? "agente de impressão offline" : "agentes de impressão offline"}`);
  if (prazos.atrasados > 0) alertas.push(`${prazos.atrasados} ${prazos.atrasados === 1 ? "atrasado" : "atrasados"}`);

  const dias = d?.por_dia ?? [];
  const melhor = dias.reduce<PontoDoDia | null>((m, x) => (!m || Number(x.total) > Number(m.total) ? x : m), null);

  // Rosca: até 6 contas com nome; o resto vira "Outras".
  const porConta = d?.por_conta ?? [];
  const medida = (x: { vendas: number; pedidos: number }) => (veValores ? Number(x.vendas) : x.pedidos);
  const totalContas = porConta.reduce((s, c) => s + medida(c), 0) || 1;
  const fatias = porConta.slice(0, 6).map((c) => ({ nome: c.apelido, valor: medida(c) }));
  if (porConta.length > 6) fatias.push({ nome: "Outras", valor: porConta.slice(6).reduce((s, c) => s + medida(c), 0) });

  // Categorias: as 7 maiores, "Outras categorias" e, por último, sem categoria.
  const cats = (d?.por_categoria ?? []).map((c) => ({ ...c, vendas: Number(c.vendas) }));
  const comCat = cats.filter((c) => !c.sem);
  const linhasCat = comCat.slice(0, 7).map((c) => ({ nome: c.categoria, valor: c.vendas, cinza: false }));
  if (comCat.length > 7) linhasCat.push({ nome: "Outras categorias", valor: comCat.slice(7).reduce((s, c) => s + c.vendas, 0), cinza: true });
  const semCat = cats.find((c) => c.sem);
  if (semCat) linhasCat.push({ nome: semCat.categoria, valor: semCat.vendas, cinza: true });
  const totalCat = linhasCat.reduce((s, c) => s + c.valor, 0) || 1;
  const maiorCat = Math.max(1, ...linhasCat.map((c) => c.valor));

  const horas = d?.por_hora ?? [];
  const pico = horas.reduce<{ hora: number; pedidos: number } | null>((m, h) => (!m || h.pedidos > m.pedidos ? h : m), null);

  const produtos = [...(d?.produtos ?? [])].map((p) => ({ ...p, vendas: Number(p.vendas) }));
  if (!veValores) produtos.sort((a, x) => x.pedidos - a.pedidos);

  const TH = "border-b border-linha px-[10px] py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-suave whitespace-nowrap";
  const TD = "border-b border-linha-suave px-[10px] py-[9px] align-middle";
  const NUM = "text-right font-mono tabular-nums";

  return (
    <Casca frente="painel" email={user.email ?? "sem e-mail"}>
      <div className="shrink-0 border-b border-linha bg-superficie">
        <div className="flex flex-wrap items-center gap-2 px-5 py-[10px]">
          <FiltroDeData texto={periodo.rotulo} filtro={filtro} />
          <FiltroDeIntegracao contas={contas} escolhidas={escolhidas} />
          <span className="flex-1" />
          <Link
            href="/expedicao"
            className="rounded-[9px] border border-linha px-3 py-[6px] text-[12.5px] font-semibold text-tinta no-underline"
          >
            Ir para a esteira
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-[14px] bg-fundo p-5">
        {error && (
          <p className="m-0 rounded-[10px] border border-critico-linha bg-critico-bg px-[14px] py-[10px] text-[12.5px] font-semibold text-critico">
            O Painel não carregou: {error.message}
          </p>
        )}

        {alertas.length > 0 && (
          <p className="m-0 flex flex-wrap items-center gap-[10px] rounded-[10px] border border-critico-linha bg-critico-bg px-[14px] py-[10px] text-[12.5px] font-semibold text-critico">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
            {alertas.map((a, i) => (
              <span key={a} className="flex items-center gap-[10px]">
                {i > 0 && <span aria-hidden="true" className="text-critico-linha">·</span>}
                {a}
              </span>
            ))}
            <Link href="/expedicao?etapa=aberto" className="ml-auto font-semibold text-critico underline underline-offset-[3px]">
              Resolver
            </Link>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {veValores && <Numero rotulo="Faturamento" valor={moeda(r.faturamento)} agora={Number(r.faturamento)} antes={Number(r.faturamento_antes)} cmp={cmp} />}
          <Numero
            rotulo="Pedidos"
            valor={numero(r.pedidos)}
            agora={r.pedidos}
            antes={r.pedidos_antes}
            cmp={cmp}
            extra={`${numero(r.unidades)} ${r.unidades === 1 ? "unidade" : "unidades"}`}
          />
          {veValores && <Numero rotulo="Ticket médio" valor={moeda(ticket)} agora={ticket} antes={ticketAntes} cmp={cmp} />}
          {/* Era "Pedidos conferidos", mas a conferência ainda é feita na
              Lexos e a bancada do ZYNTRA contava zero. */}
          <Numero
            rotulo="Pedidos enviados"
            valor={numero(enviados.enviados)}
            agora={enviados.enviados}
            antes={enviados.enviados_antes}
            cmp={cmp}
            extra="saíram do galpão no período"
          />
        </div>

        <section className="rounded-[10px] border border-linha bg-superficie px-5 py-4">
          <div className="mb-3 flex flex-wrap items-baseline gap-3">
            <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">{veValores ? "Vendas por dia" : "Pedidos por dia"}</h2>
            <span className="text-[12px] text-suave">pelo pagamento, sem os cancelados</span>
            {melhor && Number(melhor.total) > 0 && (
              <span className="ml-auto text-[12px] text-suave">
                melhor dia <b className="font-semibold text-tinta">{diaLegivel(melhor.dia)}</b>
                {veValores && (
                  <>
                    {" "}— <span className="font-mono font-semibold text-tinta">{moeda(melhor.total)}</span>
                  </>
                )}{" "}
                · {melhor.pedidos} {melhor.pedidos === 1 ? "pedido" : "pedidos"}
              </span>
            )}
          </div>
          <GraficoPorDia dias={dias} emReais={veValores} />
        </section>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <div className="mb-3 flex flex-wrap items-baseline gap-3">
              <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">{veValores ? "Vendas por conta" : "Pedidos por conta"}</h2>
              <span className="text-[12px] text-suave">no período</span>
            </div>
            {porConta.length === 0 ? (
              <p className="m-0 py-6 text-[13px] text-suave">Nenhuma venda no período escolhido.</p>
            ) : (
              <div className="grid items-center gap-5 sm:grid-cols-[190px_minmax(0,1fr)]">
                <Rosca
                  fatias={fatias}
                  centro={veValores ? moeda(r.faturamento, 0) : numero(r.pedidos)}
                  legenda={veValores ? "Vendas por conta" : "Pedidos por conta"}
                />
                <ul className="m-0 flex max-w-[300px] list-none flex-col gap-2 p-0 text-[12.5px]">
                  {fatias.map((f, i) => (
                    <li key={f.nome} className="flex items-center gap-2">
                      <i className="inline-block h-[10px] w-[10px] shrink-0 rounded-[3px]" style={{ background: CORES_CONTAS[i % CORES_CONTAS.length] }} />
                      <span className="min-w-0 truncate">{f.nome}</span>
                      <span className="ml-auto font-mono tabular-nums">{Math.round((f.valor / totalContas) * 100)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <h2 className="m-0 mb-3 text-[14px] font-bold tracking-[-0.01em]">A esteira agora</h2>
            {ETAPAS.map((e) => {
              const n = esteira[e.etapa] ?? 0;
              return (
                <Link
                  key={e.etapa}
                  href={`/expedicao?etapa=${e.etapa}`}
                  className="flex items-center gap-[10px] border-b border-linha-suave py-[7px] text-tinta no-underline last:border-b-0"
                >
                  <span className="flex-1 text-[12.5px]">{e.rotulo}</span>
                  <span className="h-[5px] w-[90px] shrink-0 rounded-full bg-fundo">
                    <span className={`block h-[5px] rounded-full ${e.cor}`} style={{ width: `${Math.round((n / maiorEtapa) * 100)}%` }} />
                  </span>
                  <span className={`w-[30px] text-right font-mono text-[13px] font-semibold tabular-nums ${e.etapa === "aberto" && n > 0 ? "text-critico" : ""}`}>
                    {n}
                  </span>
                </Link>
              );
            })}
            <div className="mt-[14px] border-t border-linha pt-3">
              <Rotulo>Risco de atraso</Rotulo>
              <div className="mt-2 flex gap-2">
                <Prazo valor={prazos.atrasados} texto="atrasados" tom={prazos.atrasados > 0 ? "critico" : "neutro"} />
                <Prazo valor={prazos.vencendo_em_2h} texto="vencem em 2h" tom={prazos.vencendo_em_2h > 0 ? "atencao" : "neutro"} />
                <Prazo valor={prazos.vencendo_hoje} texto="vencem hoje" />
              </div>
            </div>
          </section>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="min-w-0 rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <div className="mb-2 flex flex-wrap items-baseline gap-3">
              <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">Vendas por categoria</h2>
              <span className="text-[12px] text-suave">categoria do produto no Catálogo</span>
            </div>
            {linhasCat.length === 0 ? (
              <p className="m-0 py-6 text-[13px] text-suave">Nenhum item vendido no período.</p>
            ) : (
              linhasCat.map((c) => (
                <div key={c.nome} className="flex items-center gap-[10px] border-b border-linha-suave py-[7px] text-[12.5px] last:border-b-0">
                  <span className="w-[170px] shrink-0 truncate" title={c.nome}>{c.nome}</span>
                  <span className="h-[5px] min-w-[40px] flex-1 rounded-full bg-fundo">
                    <span className={`block h-[5px] rounded-full ${c.cinza ? "bg-cinza" : "bg-tinta"}`} style={{ width: `${Math.round((c.valor / maiorCat) * 100)}%` }} />
                  </span>
                  {veValores && <span className="w-[92px] text-right font-mono tabular-nums">{moeda(c.valor, 0)}</span>}
                  <span className="w-[38px] text-right font-mono tabular-nums text-suave">{Math.round((c.valor / totalCat) * 100)}%</span>
                </div>
              ))
            )}
          </section>

          <section className="min-w-0 rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <div className="mb-3 flex flex-wrap items-baseline gap-3">
              <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">Pedidos por hora</h2>
              <span className="text-[12px] text-suave">hora do pagamento</span>
              {pico && pico.pedidos > 0 && (
                <span className="ml-auto text-[12px] text-suave">
                  pico às <b className="font-semibold text-tinta">{pico.hora}h</b> — {numero(pico.pedidos)} {pico.pedidos === 1 ? "pedido" : "pedidos"}
                </span>
              )}
            </div>
            <PedidosPorHora horas={horas} />
          </section>
        </div>

        <MaisVendidos produtos={produtos} veValores={veValores} />

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="min-w-0 rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <h2 className="m-0 mb-3 text-[14px] font-bold tracking-[-0.01em]">Vendas por conta</h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr>
                    <th className={TH}>Conta</th>
                    {veValores && <th className={`${TH} text-right`}>Vendas</th>}
                    <th className={`${TH} text-right`}>Pedidos</th>
                    <th className={`${TH} text-right`}>Itens</th>
                  </tr>
                </thead>
                <tbody>
                  {porConta.map((c) => (
                    <tr key={c.id}>
                      <td className={`${TD} font-semibold`}>{c.apelido}</td>
                      {veValores && <td className={`${TD} ${NUM}`}>{moeda(c.vendas)}</td>}
                      <td className={`${TD} ${NUM}`}>{numero(c.pedidos)}</td>
                      <td className={`${TD} ${NUM}`}>{numero(c.itens)}</td>
                    </tr>
                  ))}
                  {porConta.length === 0 && (
                    <tr><td colSpan={4} className={`${TD} text-suave`}>Nenhuma venda no período.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="min-w-0 rounded-[10px] border border-linha bg-superficie px-5 py-4">
            <div className="mb-3 flex flex-wrap items-baseline gap-3">
              <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">Vendas por empresa</h2>
              <span className="text-[12px] text-suave">empresa emissora da conta</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr>
                    <th className={TH}>Empresa</th>
                    {veValores && <th className={`${TH} text-right`}>Vendas</th>}
                    <th className={`${TH} text-right`}>Pedidos</th>
                    <th className={`${TH} text-right`}>Itens</th>
                  </tr>
                </thead>
                <tbody>
                  {(d?.por_empresa ?? []).map((e) => (
                    <tr key={e.id ?? "sem"}>
                      <td className={TD}>
                        <b className={`font-semibold ${e.id ? "" : "text-critico"}`}>{e.empresa ?? "Sem empresa emissora"}</b>
                        <span className="mt-[2px] block text-[11px] text-suave">{e.id ? e.razao : e.contas.join(", ")}</span>
                      </td>
                      {veValores && <td className={`${TD} ${NUM}`}>{moeda(e.vendas)}</td>}
                      <td className={`${TD} ${NUM}`}>{numero(e.pedidos)}</td>
                      <td className={`${TD} ${NUM}`}>{numero(e.itens)}</td>
                    </tr>
                  ))}
                  {(d?.por_empresa ?? []).length === 0 && (
                    <tr><td colSpan={4} className={`${TD} text-suave`}>Nenhuma venda no período.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </Casca>
  );
}

function diaLegivel(iso: string) {
  return new Date(`${iso}T12:00:00-03:00`).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

/** O número e, quando o período é fechado, a variação contra o anterior do mesmo tamanho. */
function Numero({
  rotulo,
  valor,
  agora,
  antes,
  cmp,
  extra,
}: {
  rotulo: string;
  valor: string;
  agora: number;
  antes: number;
  cmp: boolean;
  extra?: string;
}) {
  const variacao = cmp && antes > 0 ? Math.round(((agora - antes) / antes) * 100) : null;
  const subiu = (variacao ?? 0) > 0;
  return (
    <div className="rounded-[10px] border border-linha bg-superficie px-4 py-[14px]">
      <Rotulo>{rotulo}</Rotulo>
      <div className="mt-[6px] font-mono text-[26px] font-semibold tracking-[-0.03em] tabular-nums">{valor}</div>
      <div className="mt-1 flex flex-wrap items-center gap-[5px] text-[11.5px] text-suave">
        {variacao !== null && variacao !== 0 && (
          <span className={`flex items-center gap-[4px] font-semibold ${subiu ? "text-ok" : "text-critico"}`}>
            {subiu ? "▲" : "▼"} {Math.abs(variacao)}%
          </span>
        )}
        {cmp && <span>{variacao === null ? "sem o período anterior" : variacao === 0 ? "igual ao período anterior" : "vs. período anterior"}</span>}
        {extra && <span>{cmp ? "· " : ""}{extra}</span>}
      </div>
    </div>
  );
}

function Prazo({ valor, texto, tom = "neutro" }: { valor: number; texto: string; tom?: "neutro" | "atencao" | "critico" }) {
  const estilo =
    tom === "critico"
      ? "border-critico-linha bg-critico-bg text-critico"
      : tom === "atencao"
        ? "border-atencao-linha bg-atencao-bg text-atencao"
        : "border-linha";
  return (
    <span className={`flex-1 rounded-lg border px-[10px] py-2 ${estilo}`}>
      <b className="block font-mono text-[18px] font-semibold">{valor}</b>
      <span className={`mt-px block text-[11px] ${tom === "neutro" ? "text-suave" : ""}`}>{texto}</span>
    </span>
  );
}

function Rotulo({ children }: { children: React.ReactNode }) {
  return <div className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">{children}</div>;
}
