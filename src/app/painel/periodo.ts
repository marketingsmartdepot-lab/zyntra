/**
 * O filtro de data do Painel, no formato do da Lexos: atalhos, intervalo
 * relativo, intervalo fixo e "Excluir…".
 *
 * O filtro vai na URL como texto curto (`?data=rel:anterior:30:dias:0`) e é
 * resolvido em datas no servidor, na hora. Guardar as datas já calculadas
 * faria um link salvo de "Últimos 30 dias" ficar preso no dia em que foi
 * salvo.
 *
 * Fuso fixo de São Paulo (-03:00): o Brasil não tem horário de verão desde
 * 2019, e o dia da venda é o dia daqui, não o de Greenwich.
 */

export type Unidade = "dias" | "semanas" | "meses" | "trimestres" | "anos";
export type Direcao = "anterior" | "atual" | "proximo";
export type ModoFixo = "entre" | "antes" | "em" | "depois";

export type FiltroData =
  | { tipo: "tudo" }
  | { tipo: "atalho"; chave: ChaveAtalho }
  | { tipo: "relativo"; direcao: Direcao; n: number; unidade: Unidade; incluirAtual: boolean }
  | { tipo: "fixo"; modo: ModoFixo; de: string; ate: string }
  | { tipo: "excluir"; dow: number[]; mes: number[]; tri: number[]; hora: number[] };

export const ATALHOS = [
  { chave: "hoje", rotulo: "Hoje" },
  { chave: "ontem", rotulo: "Ontem" },
  { chave: "semana_anterior", rotulo: "Semana anterior" },
  { chave: "ult7", rotulo: "Últimos 7 dias" },
  { chave: "ult30", rotulo: "Últimos 30 dias" },
  { chave: "mes_anterior", rotulo: "Mês anterior", grupo: 2 },
  { chave: "3meses", rotulo: "3 meses anteriores", grupo: 2 },
  { chave: "12meses", rotulo: "12 meses anteriores", grupo: 2 },
] as const;
export type ChaveAtalho = (typeof ATALHOS)[number]["chave"];

export const PADRAO: FiltroData = {
  tipo: "relativo",
  direcao: "anterior",
  n: 30,
  unidade: "dias",
  incluirAtual: false,
};

export const DIAS_DA_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const UNIDADE_SINGULAR: Record<Unidade, string> = {
  dias: "dia",
  semanas: "semana",
  meses: "mês",
  trimestres: "trimestre",
  anos: "ano",
};

// ---------- texto da URL <-> filtro ----------

const lista = (t: string) =>
  t.split(",").map((x) => Number(x)).filter((x) => Number.isInteger(x));

export function lerFiltro(texto: string | undefined): FiltroData {
  if (!texto) return PADRAO;
  const [tipo, ...resto] = texto.split(":");

  if (tipo === "tudo") return { tipo: "tudo" };

  if (tipo === "atalho" && ATALHOS.some((a) => a.chave === resto[0])) {
    return { tipo: "atalho", chave: resto[0] as ChaveAtalho };
  }

  if (tipo === "rel") {
    const [direcao, n, unidade, incluir] = resto;
    if (
      ["anterior", "atual", "proximo"].includes(direcao) &&
      ["dias", "semanas", "meses", "trimestres", "anos"].includes(unidade) &&
      Number(n) >= 1
    ) {
      return {
        tipo: "relativo",
        direcao: direcao as Direcao,
        n: Math.min(Math.floor(Number(n)), 3650),
        unidade: unidade as Unidade,
        incluirAtual: incluir === "1",
      };
    }
  }

  if (tipo === "fixo") {
    // As datas podem trazer hora ("2026-11-03T10:00"), e a hora tem ":".
    const [modo, ...datas] = resto;
    const texto2 = datas.join(":");
    const [de, ate = ""] = texto2.split("~");
    if (["entre", "antes", "em", "depois"].includes(modo) && dataValida(de)) {
      if (modo !== "entre" || dataValida(ate)) {
        return { tipo: "fixo", modo: modo as ModoFixo, de, ate };
      }
    }
  }

  if (tipo === "excluir") {
    const partes = Object.fromEntries(
      resto.join(":").split(";").map((p) => {
        const [k, v = ""] = p.split("=");
        return [k, lista(v)];
      }),
    ) as Record<string, number[]>;
    return {
      tipo: "excluir",
      dow: (partes.dow ?? []).filter((x) => x >= 0 && x <= 6),
      mes: (partes.mes ?? []).filter((x) => x >= 1 && x <= 12),
      tri: (partes.tri ?? []).filter((x) => x >= 1 && x <= 4),
      hora: (partes.hora ?? []).filter((x) => x >= 0 && x <= 23),
    };
  }

  return PADRAO;
}

export function escreverFiltro(f: FiltroData): string {
  switch (f.tipo) {
    case "tudo":
      return "tudo";
    case "atalho":
      return `atalho:${f.chave}`;
    case "relativo":
      return `rel:${f.direcao}:${f.n}:${f.unidade}:${f.incluirAtual ? 1 : 0}`;
    case "fixo":
      return `fixo:${f.modo}:${f.de}${f.modo === "entre" ? `~${f.ate}` : ""}`;
    case "excluir":
      return `excluir:dow=${f.dow.join(",")};mes=${f.mes.join(",")};tri=${f.tri.join(",")};hora=${f.hora.join(",")}`;
  }
}

function dataValida(t: string) {
  return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(t) && !Number.isNaN(Date.parse(`${t.slice(0, 10)}T12:00:00-03:00`));
}

// ---------- datas no fuso de São Paulo ----------

/** Um dia do calendário daqui, sem hora. Meses de 1 a 12. */
export type Dia = { a: number; m: number; d: number };

export function hojeEmSaoPaulo(agora = new Date()): Dia {
  const t = new Date(agora.getTime() - 3 * 3600_000);
  return { a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function somarDias(x: Dia, n: number): Dia {
  const t = new Date(Date.UTC(x.a, x.m - 1, x.d + n));
  return { a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function somarMeses(x: Dia, n: number): Dia {
  const t = new Date(Date.UTC(x.a, x.m - 1 + n, 1));
  return { a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: 1 };
}

function diaDaSemana(x: Dia) {
  return new Date(Date.UTC(x.a, x.m - 1, x.d)).getUTCDay();
}

const dd = (n: number) => String(n).padStart(2, "0");
export const diaIso = (x: Dia) => `${x.a}-${dd(x.m)}-${dd(x.d)}`;
export const lerDia = (t: string): Dia => ({ a: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)), d: Number(t.slice(8, 10)) });

/** Meia-noite daquele dia em São Paulo, como instante. */
const inicio = (x: Dia) => `${diaIso(x)}T00:00:00-03:00`;

function inicioDaUnidade(x: Dia, u: Unidade): Dia {
  if (u === "dias") return x;
  if (u === "semanas") return somarDias(x, -diaDaSemana(x));
  if (u === "meses") return { a: x.a, m: x.m, d: 1 };
  if (u === "trimestres") return { a: x.a, m: Math.floor((x.m - 1) / 3) * 3 + 1, d: 1 };
  return { a: x.a, m: 1, d: 1 };
}

function somarUnidades(x: Dia, u: Unidade, n: number): Dia {
  if (u === "dias") return somarDias(x, n);
  if (u === "semanas") return somarDias(x, 7 * n);
  if (u === "meses") return somarMeses(x, n);
  if (u === "trimestres") return somarMeses(x, 3 * n);
  return somarMeses(x, 12 * n);
}

export type Periodo = {
  /** Instantes ISO; `ate` é exclusivo. Nulo = sem limite daquele lado. */
  de: string | null;
  ate: string | null;
  excluir: { dow: number[]; mes: number[]; tri: number[]; hora: number[] } | null;
  rotulo: string;
};

export function resolver(f: FiltroData, agora = new Date()): Periodo {
  const hoje = hojeEmSaoPaulo(agora);
  const amanha = somarDias(hoje, 1);
  const p = (de: Dia | null, ate: Dia | null, rotulo: string): Periodo => ({
    de: de ? inicio(de) : null,
    ate: ate ? inicio(ate) : null,
    excluir: null,
    rotulo,
  });

  switch (f.tipo) {
    case "tudo":
      return p(null, null, "");

    case "atalho": {
      const rot = ATALHOS.find((a) => a.chave === f.chave)!.rotulo;
      switch (f.chave) {
        case "hoje":
          return p(hoje, amanha, rot);
        case "ontem":
          return p(somarDias(hoje, -1), hoje, rot);
        case "semana_anterior": {
          const esta = inicioDaUnidade(hoje, "semanas");
          return p(somarDias(esta, -7), esta, rot);
        }
        case "ult7":
          return p(somarDias(hoje, -7), hoje, rot);
        case "ult30":
          return p(somarDias(hoje, -30), hoje, rot);
        case "mes_anterior": {
          const este = inicioDaUnidade(hoje, "meses");
          return p(somarMeses(este, -1), este, rot);
        }
        case "3meses": {
          const este = inicioDaUnidade(hoje, "meses");
          return p(somarMeses(este, -3), este, rot);
        }
        case "12meses": {
          const este = inicioDaUnidade(hoje, "meses");
          return p(somarMeses(este, -12), este, rot);
        }
      }
      break;
    }

    case "relativo": {
      const u = f.unidade;
      const atual = inicioDaUnidade(hoje, u);
      const proxima = somarUnidades(atual, u, 1);
      const nome = f.n === 1 ? UNIDADE_SINGULAR[u] : u;
      const incluindo = f.incluirAtual ? `, incluindo ${u === "dias" ? "hoje" : `${u === "semanas" ? "esta" : "este"} ${UNIDADE_SINGULAR[u]}`}` : "";

      if (f.direcao === "atual") {
        const rot = u === "dias" ? "Hoje" : `${u === "semanas" ? "Esta" : "Este"} ${UNIDADE_SINGULAR[u]}`;
        return p(atual, proxima, rot);
      }
      if (f.direcao === "anterior") {
        return p(
          somarUnidades(atual, u, -f.n),
          f.incluirAtual ? proxima : atual,
          `${f.n} ${nome} ${f.n === 1 ? "anterior" : "anteriores"}${incluindo}`,
        );
      }
      return p(
        f.incluirAtual ? atual : proxima,
        somarUnidades(proxima, u, f.n),
        `${f.n === 1 ? "Próximo" : "Próximos"} ${f.n} ${nome}${incluindo}`,
      );
    }

    case "fixo": {
      const instante = (t: string, fimDoDia: boolean) => {
        if (t.includes("T")) return `${t}:00-03:00`;
        const d = lerDia(t);
        return inicio(fimDoDia ? somarDias(d, 1) : d);
      };
      const legivel = (t: string) => {
        const d = lerDia(t);
        const hora = t.includes("T") ? ` ${t.slice(11, 16)}` : "";
        return `${d.d} ${MESES_CURTOS[d.m - 1]} ${d.a}${hora}`;
      };
      if (f.modo === "entre") {
        return {
          de: instante(f.de, false),
          ate: instante(f.ate, true),
          excluir: null,
          rotulo: `${legivel(f.de)} – ${legivel(f.ate)}`,
        };
      }
      if (f.modo === "antes") return { de: null, ate: instante(f.de, false), excluir: null, rotulo: `Antes de ${legivel(f.de)}` };
      if (f.modo === "depois") return { de: instante(f.de, true), ate: null, excluir: null, rotulo: `Depois de ${legivel(f.de)}` };
      return { de: instante(f.de, false), ate: instante(f.de, true), excluir: null, rotulo: legivel(f.de) };
    }

    case "excluir": {
      const partes: string[] = [];
      if (f.dow.length) partes.push(f.dow.length === 1 ? DIAS_DA_SEMANA[f.dow[0]] : `${f.dow.length} dias da semana`);
      if (f.mes.length) partes.push(f.mes.length === 1 ? MESES[f.mes[0] - 1] : `${f.mes.length} meses`);
      if (f.tri.length) partes.push(f.tri.length === 1 ? `${f.tri[0]}º trimestre` : `${f.tri.length} trimestres`);
      if (f.hora.length) partes.push(f.hora.length === 1 ? `${f.hora[0]}h` : `${f.hora.length} horas`);
      return {
        de: null,
        ate: null,
        excluir: { dow: f.dow, mes: f.mes, tri: f.tri, hora: f.hora },
        rotulo: partes.length ? `Exclui ${partes.join(", ")}` : "",
      };
    }
  }
  return resolver(PADRAO, agora);
}

/** "3 nov – 2 dez, 2026": o que o rodapé da janela mostra. */
export function faixaLegivel(per: Periodo): string {
  const fmt = (iso: string, menosUm: boolean) => {
    const t = new Date(new Date(iso).getTime() - (menosUm ? 1 : 0) - 3 * 3600_000);
    return { d: t.getUTCDate(), m: MESES_CURTOS[t.getUTCMonth()], a: t.getUTCFullYear() };
  };
  if (!per.de && !per.ate) return "todo o período";
  if (per.de && !per.ate) { const a = fmt(per.de, false); return `a partir de ${a.d} ${a.m}, ${a.a}`; }
  if (!per.de && per.ate) { const b = fmt(per.ate, true); return `até ${b.d} ${b.m}, ${b.a}`; }
  const a = fmt(per.de!, false);
  const b = fmt(per.ate!, true);
  return a.a === b.a ? `${a.d} ${a.m} – ${b.d} ${b.m}, ${b.a}` : `${a.d} ${a.m}, ${a.a} – ${b.d} ${b.m}, ${b.a}`;
}
