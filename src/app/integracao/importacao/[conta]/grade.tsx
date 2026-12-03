"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importarAnuncios, reimportar } from "./acoes";
import type { LinhaImportacao, Situacao } from "./dados";

const COLUNAS = ["Sku", "Título", "Plataforma Id", "Tipo", "Data de importação", "Status Plataforma", "Status", "Retorno"] as const;
type Coluna = (typeof COLUNAS)[number];

const ICONE: Record<Situacao, [string, string]> = {
  ok: ["✓", "bg-ok"],
  erro: ["✕", "bg-critico"],
  fila: ["◷", "bg-[#6a3f98]"],
  aviso: ["!", "bg-[#c98a12]"],
};
const COR_RETORNO: Record<Situacao, string> = { ok: "text-suave", erro: "text-critico", fila: "text-suave", aviso: "text-atencao" };

const TH = "whitespace-nowrap border-b border-linha bg-fundo px-[10px] py-[9px] text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-suave";
const TD = "border-b border-linha-suave px-[10px] py-[9px] align-middle text-[12.5px]";
const ACAO = "whitespace-nowrap text-[13px] font-semibold text-tinta disabled:text-[#a9a69d]";

export function Grade({
  contaId,
  linhas,
  totais,
  filtrados,
  pagina,
  paginas,
  porPagina,
  busca,
  status,
  rodando,
  progresso,
  ultima,
  detalhes,
  podeMexer,
}: {
  contaId: string;
  linhas: (LinhaImportacao & { data: string })[];
  totais: Record<Situacao, number> & { total: number };
  filtrados: number;
  pagina: number;
  paginas: number;
  porPagina: number;
  busca: string;
  status: string;
  rodando: boolean;
  progresso: string;
  ultima: string;
  detalhes: { rotulo: string; valor: string }[];
  podeMexer: boolean;
}) {
  const router = useRouter();
  const base = `/integracao/conta/${contaId}`;
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [ocultas, setOcultas] = useState<Set<Coluna>>(new Set());
  const [menuColunas, setMenuColunas] = useState(false);
  const [painel, setPainel] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [trabalhando, iniciar] = useTransition();

  // Enquanto a importação roda, a tela se atualiza sozinha.
  useEffect(() => {
    if (!rodando) return;
    const t = setInterval(() => router.refresh(), 10000);
    return () => clearInterval(t);
  }, [rodando, router]);

  const href = (m: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const v = { aba: "importacao", busca, status, pagina: String(pagina), ...m };
    for (const [k, x] of Object.entries(v)) if (x && !(k === "pagina" && x === "1")) p.set(k, String(x));
    const q = p.toString();
    return q ? `${base}?${q}` : base;
  };
  const mostra = (c: Coluna) => !ocultas.has(c);
  const todos = linhas.length > 0 && linhas.every((l) => marcados.has(l.id));

  function importar() {
    setAviso(null);
    iniciar(async () => {
      const r = await importarAnuncios(contaId);
      setAviso(r.ok ? { ok: true, texto: "Importação começou. Leva uns minutos; a tela se atualiza sozinha." } : { ok: false, texto: r.mensagem ?? "Não deu certo." });
      router.refresh();
    });
  }
  function reimportarMarcados() {
    setAviso(null);
    iniciar(async () => {
      const r = await reimportar(contaId, [...marcados]);
      setAviso(
        r.falhas.length
          ? { ok: false, texto: `${r.ok} lidos de novo · ${r.falhas.length} com problema: ${r.falhas.join(" · ")}` }
          : { ok: true, texto: `${r.ok} ${r.ok === 1 ? "anúncio lido" : "anúncios lidos"} de novo no ML.` },
      );
      setMarcados(new Set());
      router.refresh();
    });
  }

  return (
    <div className="relative flex flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-[14px] bg-superficie px-5 pb-[6px] pt-[14px]">
        <button
          type="button"
          onClick={importar}
          disabled={!podeMexer || rodando || trabalhando}
          className="rounded-lg border border-tinta bg-superficie px-4 py-2 text-[13px] font-semibold text-tinta disabled:border-linha disabled:text-[#a9a69d]"
        >
          {rodando ? "Importando…" : "Importar anúncios"}
        </button>
        <button type="button" onClick={() => setPainel(true)} className="text-[12px] text-suave underline">
          Detalhes da última importação
        </button>
        <span className="ml-auto text-[12px] text-suave">{rodando ? <b className="font-semibold text-tinta">{progresso}</b> : ultima}</span>
      </div>

      <div className="flex flex-wrap items-center gap-[18px] border-b border-linha bg-superficie px-5 pb-[10px] pt-2">
        <button type="button" className={ACAO} onClick={() => router.refresh()}>⟳ Atualizar</button>
        <button type="button" className={ACAO} disabled={!podeMexer || !marcados.size || trabalhando} onClick={reimportarMarcados} title="Lê de novo no ML só os anúncios marcados">
          + Reimportar
        </button>
        <a className={ACAO} href={`/integracao/importacao/${contaId}/exportar`}>⤓ Exportar Excel</a>
        <Link className={ACAO} href={`${base}?aba=importacao`}>× Limpar Filtros</Link>
        <span className="ml-auto flex items-center gap-4">
          <span className="relative">
            <button type="button" className={ACAO} onClick={() => setMenuColunas(!menuColunas)}>Colunas ▾</button>
            {menuColunas && (
              <div className="absolute right-0 top-7 z-10 min-w-[200px] rounded-[7px] border border-linha bg-superficie py-1 shadow-[0_6px_18px_rgba(17,25,28,.14)]">
                {COLUNAS.map((c) => (
                  <label key={c} className="flex cursor-pointer items-center gap-[9px] px-[14px] py-[6px] text-[12.5px]">
                    <input
                      type="checkbox"
                      className="accent-tinta"
                      checked={mostra(c)}
                      onChange={() => {
                        const n = new Set(ocultas);
                        if (n.has(c)) n.delete(c);
                        else n.add(c);
                        setOcultas(n);
                      }}
                    />
                    {c}
                  </label>
                ))}
              </div>
            )}
          </span>
          <form action={base} className="flex">
            <input type="hidden" name="aba" value="importacao" />
            {status && <input type="hidden" name="status" value={status} />}
            <input
              name="busca"
              defaultValue={busca}
              placeholder="Pesquisar"
              className="w-[180px] rounded-lg border border-linha bg-superficie px-[11px] py-[7px] text-[12.5px] outline-none focus:border-tinta"
            />
          </form>
        </span>
      </div>

      {aviso && (
        <div className={`border-b px-5 py-[11px] text-[12.5px] font-semibold ${aviso.ok ? "border-ok-linha bg-ok-bg text-ok" : "border-critico-linha bg-critico-bg text-critico"}`}>
          {aviso.texto}
        </div>
      )}

      <div className="overflow-x-auto bg-superficie">
        <table className="w-full min-w-[1100px] border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[40px]`}>
                <input
                  type="checkbox"
                  aria-label="Marcar todos desta página"
                  className="h-[15px] w-[15px] accent-tinta"
                  checked={todos}
                  disabled={!podeMexer || !linhas.length}
                  onChange={() => setMarcados(todos ? new Set() : new Set(linhas.map((l) => l.id)))}
                />
              </th>
              {mostra("Sku") && <th className={`${TH} w-[150px]`}>Sku</th>}
              {mostra("Título") && <th className={TH}>Título</th>}
              {mostra("Plataforma Id") && <th className={`${TH} w-[140px]`}>Plataforma Id</th>}
              {mostra("Tipo") && <th className={`${TH} w-[110px]`}>Tipo</th>}
              {mostra("Data de importação") && <th className={`${TH} w-[170px]`}>Data de importação ↓</th>}
              {mostra("Status Plataforma") && <th className={`${TH} w-[130px] !text-center`}>Status Plataforma</th>}
              {mostra("Status") && <th className={`${TH} w-[70px] !text-center`}>Status</th>}
              {mostra("Retorno") && <th className={TH}>Retorno</th>}
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && (
              <tr>
                <td colSpan={9} className={`${TD} py-8 text-center text-[13px] text-suave`}>
                  {totais.total === 0 ? "Nenhum anúncio importado ainda. Clique em Importar anúncios." : "Nenhum anúncio neste filtro."}
                </td>
              </tr>
            )}
            {linhas.map((l) => (
              <tr key={l.id} className={marcados.has(l.id) ? "bg-[#fdf9f0]" : ""}>
                <td className={TD}>
                  <input
                    type="checkbox"
                    aria-label={`Marcar ${l.id}`}
                    className="h-[15px] w-[15px] accent-tinta"
                    checked={marcados.has(l.id)}
                    disabled={!podeMexer}
                    onChange={() => {
                      const n = new Set(marcados);
                      if (n.has(l.id)) n.delete(l.id);
                      else n.add(l.id);
                      setMarcados(n);
                    }}
                  />
                </td>
                {mostra("Sku") && <td className={`${TD} font-mono !text-[12px]`}>{l.sku || "—"}</td>}
                {mostra("Título") && <td className={`${TD} max-w-[260px] truncate`} title={l.titulo}>{l.titulo}</td>}
                {mostra("Plataforma Id") && <td className={`${TD} font-mono !text-[11.5px] text-suave`}>{l.id}</td>}
                {mostra("Tipo") && <td className={TD}>{l.tipo}</td>}
                {mostra("Data de importação") && <td className={`${TD} font-mono !text-[12px]`}>{l.data}</td>}
                {mostra("Status Plataforma") && <td className={`${TD} text-center`}>{l.status_ml}</td>}
                {mostra("Status") && (
                  <td className={`${TD} text-center`}>
                    <span className={`inline-grid h-[19px] w-[19px] place-items-center rounded-full text-[11px] font-bold text-white ${ICONE[l.situacao][1]}`}>
                      {ICONE[l.situacao][0]}
                    </span>
                  </td>
                )}
                {mostra("Retorno") && <td className={`${TD} max-w-[360px] !text-[12px] ${COR_RETORNO[l.situacao]}`}>{l.retorno}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-[14px] border-t border-linha bg-fundo px-5 py-[9px] text-[12px] text-suave">
        <div className="flex items-center gap-1">
          <Pag href={href({ pagina: 1 })} ativo={pagina > 1}>|‹</Pag>
          <Pag href={href({ pagina: pagina - 1 })} ativo={pagina > 1}>‹</Pag>
          {Array.from({ length: Math.min(paginas, 10) }, (_, i) => {
            const n = Math.max(1, Math.min(pagina - 4, paginas - 9)) + i;
            return (
              <Pag key={n} href={href({ pagina: n })} ativo on={n === pagina}>
                {n}
              </Pag>
            );
          })}
          <Pag href={href({ pagina: pagina + 1 })} ativo={pagina < paginas}>›</Pag>
          <Pag href={href({ pagina: paginas })} ativo={pagina < paginas}>›|</Pag>
        </div>
        <span>{porPagina} itens por página</span>
        <span className="ml-auto">
          {pagina} de {Math.max(paginas, 1)} páginas ({filtrados.toLocaleString("pt-BR")} itens)
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-[14px] border-b border-linha bg-superficie px-5 py-3 text-[13px]">
        <Link href={href({ status: undefined, pagina: 1 })} className={status ? "text-tinta" : "font-semibold text-tinta"}>
          Total: <b>{totais.total.toLocaleString("pt-BR")} anúncios</b>
        </Link>
        {(["ok", "erro", "fila", "aviso"] as Situacao[]).map((s) => (
          <span key={s} className="flex items-center gap-[14px]">
            <span className="text-linha">|</span>
            <Link href={href({ status: s, pagina: 1 })} className={`inline-flex items-center gap-[6px] font-semibold tabular-nums ${status === s ? "underline" : ""}`}>
              <span className={`inline-grid h-[19px] w-[19px] place-items-center rounded-full text-[11px] font-bold text-white ${ICONE[s][1]}`}>{ICONE[s][0]}</span>
              {totais[s].toLocaleString("pt-BR")}
            </Link>
          </span>
        ))}
      </div>

      {painel && (
        <aside className="absolute right-0 top-0 z-20 h-full w-[min(440px,100%)] border-l border-linha bg-superficie px-6 py-[22px] shadow-[-10px_0_30px_rgba(17,25,28,.10)]">
          <button type="button" className="absolute right-[18px] top-[14px] text-[20px] text-suave" onClick={() => setPainel(false)} aria-label="Fechar">×</button>
          <h2 className="mb-4 mt-[6px] text-[17px] font-semibold tracking-[-0.01em]">Detalhes da última importação</h2>
          <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-2 border-b border-linha-suave pb-4 text-[12.5px]">
            {detalhes.map((d) => (
              <div key={d.rotulo} className="contents">
                <dt className="text-suave">{d.rotulo}</dt>
                <dd className="m-0 font-semibold">{d.valor}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mb-[10px] mt-[18px] text-[13px] font-semibold">Configuração</h3>
          {[
            [false, "Criar produto para anúncios sem vínculo", "Produto nasce no Estoque, como no Bling."],
            [false, "Converter produtos configuráveis com uma única variação em produtos simples", ""],
            [true, "Ligar as variações de anúncios ao produto pai", "Cada variação liga pelo SKU dela."],
          ].map(([on, t, d]) => (
            <div key={String(t)} className="mb-[9px] flex items-start gap-[9px] text-[12.5px] leading-[1.45]">
              <span className={`mt-[1px] inline-grid h-[19px] w-[19px] flex-none place-items-center rounded-full text-[11px] font-bold text-white ${on ? "bg-ok" : "bg-critico"}`}>{on ? "✓" : "✕"}</span>
              <span>
                {t}
                {d && <small className="block text-[11.5px] text-suave">{d}</small>}
              </span>
            </div>
          ))}
        </aside>
      )}
    </div>
  );
}

function Pag({ href, ativo, on, children }: { href: string; ativo: boolean; on?: boolean; children: React.ReactNode }) {
  const cls = `rounded-[5px] border px-2 py-[2px] text-[11.5px] ${on ? "border-tinta bg-tinta font-semibold text-white" : "border-linha bg-superficie text-tinta"}`;
  return ativo && !on ? <Link href={href} className={cls}>{children}</Link> : <span className={`${cls} ${!on ? "opacity-50" : ""}`}>{children}</span>;
}
