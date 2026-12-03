"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  DIAS_DA_SEMANA,
  MESES,
  ATALHOS,
  escreverFiltro,
  faixaLegivel,
  hojeEmSaoPaulo,
  diaIso,
  lerDia,
  resolver,
  type Dia,
  type Direcao,
  type FiltroData,
  type ModoFixo,
  type Unidade,
} from "./periodo";

/* Os dois filtros do Painel, copiados dos da Lexos: uma caixinha de data e
   uma de integração. Fechados, ocupam uma linha; abrem por cima do painel. */

function useMudarUrl() {
  const router = useRouter();
  const caminho = usePathname();
  const params = useSearchParams();
  const [pendente, iniciar] = useTransition();
  const mudar = (chave: string, valor: string | null) => {
    const novo = new URLSearchParams(params.toString());
    if (valor === null) novo.delete(chave);
    else novo.set(chave, valor);
    iniciar(() => router.push(`${caminho}?${novo.toString()}`, { scroll: false }));
  };
  return { mudar, pendente };
}

/** Fecha ao clicar fora ou apertar Esc. */
function useJanela(aberta: boolean, fechar: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberta) return;
    const fora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) fechar();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberta, fechar]);
  return ref;
}

const CHIP =
  "inline-flex items-center gap-[7px] whitespace-nowrap rounded-lg border bg-superficie px-[11px] py-[6px] text-[12.5px] text-suave";
const JANELA =
  "absolute left-0 top-[calc(100%+6px)] z-30 rounded-[10px] border border-linha bg-superficie shadow-[0_8px_24px_rgba(17,25,28,.12)]";
const BOTAO_ESCURO =
  "rounded-lg border border-tinta bg-tinta px-[13px] py-[6px] text-[12.5px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40";

function Calendario() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="shrink-0">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

// ======================= Filtro de data =======================

type Tela = "menu" | "relativo" | "fixo" | "excluir" | "excluir:dow" | "excluir:mes" | "excluir:tri" | "excluir:hora";

export function FiltroDeData({ texto, filtro }: { texto: string; filtro: FiltroData }) {
  const [aberta, setAberta] = useState(false);
  const [tela, setTela] = useState<Tela>("menu");
  const fechar = () => setAberta(false);
  const ref = useJanela(aberta, fechar);
  const { mudar, pendente } = useMudarUrl();

  const abrir = () => {
    setTela(filtro.tipo === "relativo" ? "relativo" : filtro.tipo === "fixo" ? "fixo" : filtro.tipo === "excluir" ? "excluir" : "menu");
    setAberta((x) => !x);
  };
  const aplicar = (f: FiltroData) => {
    mudar("data", escreverFiltro(f));
    setAberta(false);
  };

  return (
    <div ref={ref} className="relative">
      <span className={`${CHIP} ${aberta ? "border-tinta" : "border-linha"} ${pendente ? "opacity-60" : ""}`}>
        <button type="button" onClick={abrir} className="inline-flex items-center gap-[7px] text-suave">
          <Calendario />
          Filtro de data{texto ? ":" : ""}
          {texto && <b className="font-semibold text-tinta">{texto}</b>}
        </button>
        {texto && (
          <button type="button" aria-label="Tirar o filtro de data" onClick={() => mudar("data", "tudo")} className="ml-1 text-tinta">
            ×
          </button>
        )}
      </span>

      {aberta && (
        <div className={JANELA}>
          {tela === "menu" && <Menu filtro={filtro} ir={setTela} aplicar={aplicar} />}
          {tela === "relativo" && <Relativo filtro={filtro} voltar={() => setTela("menu")} aplicar={aplicar} />}
          {tela === "fixo" && <Fixo filtro={filtro} voltar={() => setTela("menu")} aplicar={aplicar} />}
          {tela === "excluir" && <MenuExcluir voltar={() => setTela("menu")} ir={setTela} />}
          {tela.startsWith("excluir:") && (
            <Excluir qual={tela.slice(8) as "dow" | "mes" | "tri" | "hora"} filtro={filtro} voltar={() => setTela("excluir")} aplicar={aplicar} />
          )}
        </div>
      )}
    </div>
  );
}

function Menu({ filtro, ir, aplicar }: { filtro: FiltroData; ir: (t: Tela) => void; aplicar: (f: FiltroData) => void }) {
  const item = "block w-full px-[18px] py-[7px] text-left text-[12.5px] font-semibold text-tinta hover:bg-fundo";
  return (
    <div className="w-[250px] py-2">
      {ATALHOS.map((a, i) => (
        <div key={a.chave}>
          {i > 0 && "grupo" in a && !("grupo" in ATALHOS[i - 1]) && <hr className="mx-[18px] my-[6px] border-0 border-t border-linha" />}
          <button
            type="button"
            className={`${item} ${filtro.tipo === "atalho" && filtro.chave === a.chave ? "underline underline-offset-[3px]" : ""}`}
            onClick={() => aplicar({ tipo: "atalho", chave: a.chave })}
          >
            {a.rotulo}
          </button>
        </div>
      ))}
      <hr className="mx-[18px] my-[6px] border-0 border-t border-linha" />
      <button type="button" className={item} onClick={() => ir("fixo")}>Intervalo de datas fixo…</button>
      <button type="button" className={item} onClick={() => ir("relativo")}>Intervalo de datas relativo…</button>
      <button type="button" className={item} onClick={() => ir("excluir")}>Excluir…</button>
    </div>
  );
}

function Abas<T extends string>({ opcoes, valor, mudar, voltar }: { opcoes: [T, string][]; valor: T; mudar: (v: T) => void; voltar: () => void }) {
  return (
    <div className="flex items-end gap-4 border-b border-linha px-[14px] text-[12.5px]">
      <button type="button" onClick={voltar} aria-label="Voltar" className="pb-2 pt-[9px] text-tinta">‹</button>
      {opcoes.map(([v, rot]) => (
        <button
          key={v}
          type="button"
          onClick={() => mudar(v)}
          className={`px-px pb-2 pt-[9px] ${v === valor ? "font-semibold text-tinta shadow-[inset_0_-2px_0_var(--color-tinta)]" : "text-suave"}`}
        >
          {rot}
        </button>
      ))}
    </div>
  );
}

function Rodape({ texto, acao, desligado }: { texto: React.ReactNode; acao: () => void; desligado?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-linha px-[14px] py-[10px] text-[12px] text-suave">
      <span className="font-mono">{texto}</span>
      <button type="button" onClick={acao} disabled={desligado} className={BOTAO_ESCURO}>
        Atualizar filtro
      </button>
    </div>
  );
}

const UNIDADES: [Unidade, string][] = [
  ["dias", "dias"],
  ["semanas", "semanas"],
  ["meses", "meses"],
  ["trimestres", "trimestres"],
  ["anos", "anos"],
];
const INCLUIR: Record<Unidade, string> = {
  dias: "Incluir hoje",
  semanas: "Incluir esta semana",
  meses: "Incluir este mês",
  trimestres: "Incluir este trimestre",
  anos: "Incluir este ano",
};

function Relativo({ filtro, voltar, aplicar }: { filtro: FiltroData; voltar: () => void; aplicar: (f: FiltroData) => void }) {
  const ini = filtro.tipo === "relativo" ? filtro : { direcao: "anterior" as Direcao, n: 30, unidade: "dias" as Unidade, incluirAtual: false };
  const [direcao, setDirecao] = useState<Direcao>(ini.direcao);
  const [n, setN] = useState(String(ini.n));
  const [unidade, setUnidade] = useState<Unidade>(ini.unidade);
  const [incluir, setIncluir] = useState(ini.incluirAtual);
  const valido = direcao === "atual" || Number(n) >= 1;
  const f: FiltroData = { tipo: "relativo", direcao, n: Math.max(1, Math.floor(Number(n) || 1)), unidade, incluirAtual: incluir };

  return (
    <div className="w-[330px]">
      <Abas opcoes={[["anterior", "Anterior"], ["atual", "Atual"], ["proximo", "Próximo"]]} valor={direcao} mudar={setDirecao} voltar={voltar} />
      <div className="flex flex-col gap-3 p-[14px]">
        <div className="flex gap-[10px]">
          {direcao !== "atual" && (
            <input
              id="painel-rel-n"
              type="number"
              min={1}
              value={n}
              onChange={(e) => setN(e.target.value)}
              className="w-[70px] rounded-[7px] border border-linha px-[10px] py-[6px] font-mono text-[12.5px]"
            />
          )}
          <select
            id="painel-rel-unidade"
            value={unidade}
            onChange={(e) => setUnidade(e.target.value as Unidade)}
            className="flex-1 rounded-[7px] border border-linha bg-superficie px-[10px] py-[6px] text-[12.5px]"
          >
            {UNIDADES.map(([v, r]) => (
              <option key={v} value={v}>{direcao === "atual" ? r.replace(/s$/, "").replace("mese", "mês") : r}</option>
            ))}
          </select>
        </div>
        {direcao !== "atual" && (
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <button
              type="button"
              role="switch"
              aria-checked={incluir}
              onClick={() => setIncluir((x) => !x)}
              className={`relative h-4 w-7 rounded-full ${incluir ? "bg-tinta" : "bg-linha"}`}
            >
              <span className={`absolute top-[2px] h-3 w-3 rounded-full bg-white transition-all ${incluir ? "left-[14px]" : "left-[2px]"}`} />
            </button>
            {INCLUIR[unidade]}
          </label>
        )}
      </div>
      <Rodape texto={valido ? faixaLegivel(resolver(f)) : "—"} desligado={!valido} acao={() => aplicar(f)} />
    </div>
  );
}

// ---------- intervalo fixo, com calendário de dois meses ----------

const SEMANA = ["Do", "2ª", "3ª", "4ª", "5ª", "6ª", "Sá"];

function MesDoCalendario({ ano, mes, de, ate, escolher }: { ano: number; mes: number; de: string; ate: string; escolher: (iso: string) => void }) {
  const primeiro = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const nome = new Date(Date.UTC(ano, mes - 1, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  const celulas: (number | null)[] = [...Array(primeiro).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  return (
    <div className="min-w-0">
      <div className="mb-[6px] text-center text-[12.5px] font-semibold capitalize">{nome.replace(" de ", " ")}</div>
      <div className="grid grid-cols-7 text-center font-mono text-[11.5px]">
        {SEMANA.map((s) => (
          <span key={s} className="pb-1 font-sans text-[10px] font-semibold text-suave">{s}</span>
        ))}
        {celulas.map((d, i) => {
          if (d === null) return <span key={`v${i}`} />;
          const iso = diaIso({ a: ano, m: mes, d });
          const ponta = iso === de || iso === ate;
          const dentro = de && ate && iso > de && iso < ate;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => escolher(iso)}
              className={`py-[6px] ${ponta ? "rounded-md bg-tinta font-semibold text-white" : dentro ? "bg-fundo" : "hover:bg-fundo"}`}
            >
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Fixo({ filtro, voltar, aplicar }: { filtro: FiltroData; voltar: () => void; aplicar: (f: FiltroData) => void }) {
  const hoje = diaIso(hojeEmSaoPaulo());
  const ini = filtro.tipo === "fixo" ? filtro : null;
  const [modo, setModo] = useState<ModoFixo>(ini?.modo ?? "entre");
  // Sem intervalo fixo ainda, o calendário abre no período que está valendo
  // (o "ate" do período é exclusivo: o último dia é o anterior).
  const vigente = resolver(filtro);
  const ultimoDia = vigente.ate
    ? new Date(new Date(vigente.ate).getTime() - 1 - 3 * 3600_000).toISOString().slice(0, 10)
    : hoje;
  const [de, setDe] = useState(ini?.de.slice(0, 10) ?? diaIso(lerDia(vigente.de?.slice(0, 10) ?? hoje)));
  const [ate, setAte] = useState(ini?.ate?.slice(0, 10) || ultimoDia);
  const [comHora, setComHora] = useState(Boolean(ini?.de.includes("T")));
  const [horaDe, setHoraDe] = useState(ini?.de.slice(11, 16) || "00:00");
  const [horaAte, setHoraAte] = useState(ini?.ate?.slice(11, 16) || "23:59");
  const base = lerDia(modo === "entre" ? de : de);
  const [vista, setVista] = useState<Dia>({ a: base.a, m: base.m, d: 1 });
  const segundo = vista.m === 12 ? { a: vista.a + 1, m: 1 } : { a: vista.a, m: vista.m + 1 };
  const andar = (n: number) => {
    const t = new Date(Date.UTC(vista.a, vista.m - 1 + n, 1));
    setVista({ a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: 1 });
  };

  // Entre: o primeiro clique marca o começo, o segundo o fim.
  const [proximoEhFim, setProximoEhFim] = useState(false);
  const escolher = (iso: string) => {
    if (modo !== "entre") return setDe(iso);
    if (!proximoEhFim) {
      setDe(iso);
      if (iso > ate) setAte(iso);
      setProximoEhFim(true);
    } else {
      if (iso < de) { setAte(de); setDe(iso); } else setAte(iso);
      setProximoEhFim(false);
    }
  };

  const comH = (d: string, h: string) => (comHora ? `${d}T${h}` : d);
  const f: FiltroData = { tipo: "fixo", modo, de: comH(de, horaDe), ate: modo === "entre" ? comH(ate, horaAte) : "" };
  const valido = Boolean(de) && (modo !== "entre" || (Boolean(ate) && f.ate >= f.de));
  const campo = "min-w-0 flex-1 rounded-[7px] border border-linha px-[10px] py-[6px] text-[12.5px]";

  return (
    <div className="w-[min(640px,calc(100vw-40px))]">
      <Abas opcoes={[["entre", "Entre"], ["antes", "Antes"], ["em", "Em"], ["depois", "Depois"]]} valor={modo} mudar={setModo} voltar={voltar} />
      <div className="p-[14px]">
        <div className="flex flex-wrap items-center gap-[10px]">
          <input id="painel-fixo-de" type="date" value={de} onChange={(e) => e.target.value && setDe(e.target.value)} className={campo} />
          {comHora && <input id="painel-fixo-hora-de" type="time" value={horaDe} onChange={(e) => setHoraDe(e.target.value)} className="rounded-[7px] border border-linha px-2 py-[6px] font-mono text-[12.5px]" />}
          {modo === "entre" && (
            <>
              <span className="text-[12px] text-suave">e</span>
              <input id="painel-fixo-ate" type="date" value={ate} onChange={(e) => e.target.value && setAte(e.target.value)} className={campo} />
              {comHora && <input id="painel-fixo-hora-ate" type="time" value={horaAte} onChange={(e) => setHoraAte(e.target.value)} className="rounded-[7px] border border-linha px-2 py-[6px] font-mono text-[12.5px]" />}
            </>
          )}
        </div>
        <div className="mt-3 flex items-start gap-2">
          <button type="button" aria-label="Mês anterior" onClick={() => andar(-1)} className="mt-[1px] px-1 text-[14px]">‹</button>
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-5 sm:grid-cols-2">
            <MesDoCalendario ano={vista.a} mes={vista.m} de={de} ate={modo === "entre" ? ate : de} escolher={escolher} />
            <div className="hidden sm:block">
              <MesDoCalendario ano={segundo.a} mes={segundo.m} de={de} ate={modo === "entre" ? ate : de} escolher={escolher} />
            </div>
          </div>
          <button type="button" aria-label="Próximo mês" onClick={() => andar(1)} className="mt-[1px] px-1 text-[14px]">›</button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-linha px-[14px] py-[10px] text-[12.5px]">
        <button type="button" onClick={() => setComHora((x) => !x)} className="font-semibold text-tinta">
          ◷ {comHora ? "Tirar horário" : "Adicionar horário"}
        </button>
        <button type="button" onClick={() => aplicar(f)} disabled={!valido} className={BOTAO_ESCURO}>
          Atualizar filtro
        </button>
      </div>
    </div>
  );
}

// ---------- Excluir… ----------

function MenuExcluir({ voltar, ir }: { voltar: () => void; ir: (t: Tela) => void }) {
  const item = "block w-full px-[18px] py-[7px] text-left text-[12.5px] font-semibold text-tinta hover:bg-fundo";
  return (
    <div className="w-[250px] pb-2">
      <button type="button" onClick={voltar} className="flex w-full items-center gap-2 border-b border-linha px-[14px] py-[9px] text-[12.5px] font-semibold">‹ Excluir…</button>
      <div className="pt-2">
        <button type="button" className={item} onClick={() => ir("excluir:dow")}>Dias da semana…</button>
        <button type="button" className={item} onClick={() => ir("excluir:mes")}>Meses do ano…</button>
        <button type="button" className={item} onClick={() => ir("excluir:tri")}>Trimestres do ano…</button>
        <button type="button" className={item} onClick={() => ir("excluir:hora")}>Horas do dia…</button>
      </div>
    </div>
  );
}

function Excluir({ qual, filtro, voltar, aplicar }: { qual: "dow" | "mes" | "tri" | "hora"; filtro: FiltroData; voltar: () => void; aplicar: (f: FiltroData) => void }) {
  const opcoes: [number, string][] =
    qual === "dow" ? DIAS_DA_SEMANA.map((d, i) => [i, d])
    : qual === "mes" ? MESES.map((m, i) => [i + 1, m])
    : qual === "tri" ? [1, 2, 3, 4].map((t) => [t, `${t}º trimestre`])
    : Array.from({ length: 24 }, (_, h) => [h, `${h}h`]);
  const atuais = filtro.tipo === "excluir" ? filtro[qual] : [];
  const [marcados, setMarcados] = useState<Set<number>>(new Set(atuais));
  const todos = marcados.size === opcoes.length;
  const titulo = { dow: "Dias da semana", mes: "Meses do ano", tri: "Trimestres do ano", hora: "Horas do dia" }[qual];
  const trocar = (v: number) =>
    setMarcados((s) => {
      const n = new Set(s);
      if (n.has(v)) n.delete(v); else n.add(v);
      return n;
    });
  const f: FiltroData = { tipo: "excluir", dow: [], mes: [], tri: [], hora: [], [qual]: [...marcados].sort((a, b) => a - b) };

  return (
    <div className="w-[280px]">
      <button type="button" onClick={voltar} className="flex w-full items-center gap-2 border-b border-linha px-[14px] py-[9px] text-[12.5px] font-semibold">‹ {titulo}</button>
      <div className={`max-h-[300px] overflow-y-auto px-[14px] py-2 ${qual === "hora" ? "grid grid-cols-3 gap-x-2" : ""}`}>
        <label className="col-span-3 flex items-center gap-[9px] border-b border-linha py-[7px] text-[12.5px]">
          <input type="checkbox" checked={todos} onChange={() => setMarcados(todos ? new Set() : new Set(opcoes.map(([v]) => v)))} className="h-[15px] w-[15px] accent-tinta" />
          Selecionar tudo
        </label>
        {opcoes.map(([v, rot]) => (
          <label key={v} className="flex items-center gap-[9px] py-[6px] text-[12.5px]">
            <input type="checkbox" checked={marcados.has(v)} onChange={() => trocar(v)} className="h-[15px] w-[15px] accent-tinta" />
            {rot}
          </label>
        ))}
      </div>
      <Rodape texto={marcados.size ? `${marcados.size} excluído${marcados.size > 1 ? "s" : ""}` : "nada excluído"} acao={() => aplicar(f)} />
    </div>
  );
}

// ======================= Integração =======================

export type ContaDoFiltro = { id: string; rotulo: string };

export function FiltroDeIntegracao({ contas, escolhidas }: { contas: ContaDoFiltro[]; escolhidas: string[] }) {
  const [aberta, setAberta] = useState(false);
  const ref = useJanela(aberta, () => setAberta(false));
  const { mudar, pendente } = useMudarUrl();
  const [busca, setBusca] = useState("");
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set(escolhidas));
  const visiveis = useMemo(
    () => contas.filter((c) => c.rotulo.toLowerCase().includes(busca.trim().toLowerCase())),
    [contas, busca],
  );
  const todas = contas.length > 0 && contas.every((c) => marcadas.has(c.id));
  const mudou =
    marcadas.size !== escolhidas.length || escolhidas.some((id) => !marcadas.has(id));

  const abrir = () => {
    setMarcadas(new Set(escolhidas));
    setBusca("");
    setAberta((x) => !x);
  };
  const aplicar = () => {
    // Todas marcadas é o mesmo que nenhuma: o Painel inteiro.
    const lista = [...marcadas];
    mudar("contas", lista.length === 0 || lista.length === contas.length ? null : lista.join(","));
    setAberta(false);
  };
  const trocar = (id: string) =>
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const texto =
    escolhidas.length === 0
      ? null
      : escolhidas.length === 1
        ? contas.find((c) => c.id === escolhidas[0])?.rotulo ?? "1 conta"
        : `${escolhidas.length} selecionadas`;

  return (
    <div ref={ref} className="relative">
      <span className={`${CHIP} ${aberta ? "border-tinta" : "border-linha"} ${pendente ? "opacity-60" : ""}`}>
        <button type="button" onClick={abrir} className="inline-flex items-center gap-[7px]">
          <span aria-hidden="true" className="font-serif text-suave">T</span>
          <b className="font-semibold text-tinta">Integração{texto ? ":" : ""}</b>
          {texto && <span className="text-tinta">{texto}</span>}
          {!texto && <span aria-hidden="true" className="text-[10px] text-tinta">▾</span>}
        </button>
        {texto && (
          <button type="button" aria-label="Tirar o filtro de integração" onClick={() => mudar("contas", null)} className="ml-1 text-tinta">
            ×
          </button>
        )}
      </span>

      {aberta && (
        <div className={`${JANELA} w-[340px]`}>
          <div className="p-[10px]">
            <input
              id="painel-busca-conta"
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Pesquisar na lista"
              className="w-full rounded-[7px] border border-linha px-[10px] py-[7px] text-[12.5px] outline-none focus:border-tinta"
            />
          </div>
          <div className="max-h-[320px] overflow-y-auto px-[14px] pb-2">
            <label className="flex items-center gap-[9px] border-b border-linha py-[7px] text-[12.5px] text-suave">
              <input
                type="checkbox"
                checked={todas}
                onChange={() => setMarcadas(todas ? new Set() : new Set(contas.map((c) => c.id)))}
                className="h-[15px] w-[15px] accent-tinta"
              />
              Selecionar tudo
            </label>
            {visiveis.map((c) => (
              <label key={c.id} className="flex items-center gap-[9px] py-[7px] text-[12.5px]">
                <input type="checkbox" checked={marcadas.has(c.id)} onChange={() => trocar(c.id)} className="h-[15px] w-[15px] accent-tinta" />
                {c.rotulo}
              </label>
            ))}
            {visiveis.length === 0 && <p className="m-0 py-3 text-[12.5px] text-suave">Nenhuma conta com esse nome.</p>}
          </div>
          <div className="flex justify-end border-t border-linha px-[14px] py-[10px]">
            <button type="button" onClick={aplicar} disabled={!mudou} className={BOTAO_ESCURO}>
              Adicionar filtro
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
