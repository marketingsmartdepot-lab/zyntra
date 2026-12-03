-- Contar nao e a mesma coisa que lancar.
--
-- Eu pus a contagem toda atras de `mexer_estoque`. Mas ela decidiu em 02/12
-- que divergencia de posicao na separacao SO ela resolve -- "ai a gente chama
-- pra conversar e so eu consigo resolver" -- e quem conta e o pessoal do
-- galpao, pela conta do aparelho.
--
-- Com uma permissao so, dar poder de contar daria poder de resolver
-- divergencia e de lancar entrada. Entao separa:
--
--   contar_estoque -> bipar peca, desfazer bipe, declarar vao vazio.
--                     E afirmacao sobre o que esta na prateleira, feita por
--                     quem esta olhando a prateleira.
--   mexer_estoque  -> abrir e fechar contagem, entrada, resolver divergencia.
--                     E o que mexe no estoque de verdade, e e dela.
--
-- FECHAR e dela de proposito: fechar a contagem e o ato que lanca os ajustes
-- na razao. Quem conta informa; quem assume a diferenca decide.
--
-- Barato agora: zero linhas em inventarios, bipes e entradas.
--
-- A conta do aparelho NAO recebe `contar_estoque` aqui. Conceder permissao a
-- uma conta e decisao dela, na tela de Integracao -- eu nao dou acesso a
-- ninguem por migration.

create or replace function public.permissoes_possiveis()
returns table(chave text, grupo text, rotulo text, descricao text, onde text, ordem integer)
language sql
stable
set search_path to ''
as $function$
  select * from (values
    ('ver_painel',      'Enxergar', 'Painel',
     'Os números do dia e o que está parado.', 'perfil', 1),
    ('ver_expedicao',   'Enxergar', 'Expedição',
     'A esteira: Aberto, Faturado, Separar, Conferir, Pronto.', 'perfil', 2),
    ('ver_logistica',   'Enxergar', 'Logística',
     'Doca, saída e o fechamento do Flex.', 'perfil', 3),
    ('ver_catalogo',    'Enxergar', 'Catálogo',
     'Os produtos que vieram do Bling.', 'perfil', 4),
    ('ver_estoque',     'Enxergar', 'Estoque',
     'Saldo por SKU, contagens e o histórico de cada peça.', 'perfil', 5),
    ('ver_integracao',  'Enxergar', 'Integração',
     'Contas, impressoras e pessoas.', 'perfil', 6),
    ('ver_valores',     'Enxergar', 'Valores e custos',
     'Preço do pedido e custo de envio. Sem isto, as colunas de dinheiro somem.', 'perfil', 7),

    ('separar_no_coletor','Enxergar','Separar no coletor',
     'Só a lista de separação e a tela de bipar. É o que a conta do aparelho usa: quem entra por PIN no celular não enxerga mais nada do sistema.', 'perfil', 8),

    ('mexer_integracao','Fazer',    'Conectar contas e impressoras',
     'Ligar conta do Mercado Livre, trocar credencial, mexer em impressora.', 'perfil', 10),
    ('mexer_catalogo',  'Fazer',    'Mexer no catálogo',
     'Apagar produto, restaurar ignorado, sincronizar com o Bling.', 'perfil', 11),
    ('mexer_equipe',    'Fazer',    'Mexer nas pessoas',
     'Cadastrar gente, tirar acesso, mudar o que cada uma pode.', 'perfil', 12),
    ('gerar_lista',     'Fazer',    'Gerar lista de separação',
     'Fechar um lote em Separar e mandar para Conferir.', 'perfil', 13),
    ('reter_pedido',    'Fazer',    'Reter e devolver pedido',
     'Tirar da esteira quando o problema é do canal, e trazer de volta.', 'perfil', 14),
    ('bipar_por_sku',   'Fazer',    'Conferir digitando o SKU',
     'Quando o produto não tem código de barras. Bipar lê o que está na caixa; digitar é alguém afirmando o que está.', 'perfil', 15),
    ('reiniciar_conferencia','Fazer','Reiniciar conferência',
     'Zerar uma conferência em andamento. Apaga as leituras já feitas.', 'perfil', 16),
    ('alterar_etapa',   'Fazer',    'Alterar a etapa na mão',
     'Mover a caixa para qualquer etapa, furando o caminho normal da esteira. Exige motivo escrito, e o motivo fica no histórico da caixa.', 'perfil', 17),
    ('reprocessar_pedido','Fazer',  'Reprocessar pedido',
     'Perguntar ao canal de novo o estado do pedido. Destrava etiqueta que o Mercado Livre já liberou mas que o ZYNTRA ainda não enxergou.', 'perfil', 18),
    ('contar_estoque',  'Fazer',    'Contar o estoque',
     'Bipar peça na contagem, desfazer um bipe, dizer que um vão está vazio. É afirmar o que está na prateleira — não fecha a contagem nem lança nada no estoque.', 'perfil', 19),
    ('mexer_estoque',   'Fazer',    'Lançar no estoque',
     'Abrir e fechar contagem, confirmar recebimento, lançar perda, resolver divergência de posição. O lançamento não volta atrás: erro se conserta com lançamento novo, e os dois ficam no histórico.', 'perfil', 20)
  ) as t(chave, grupo, rotulo, descricao, onde, ordem)
  order by ordem;
$function$;

-- Quem conta precisa de `contar_estoque`; quem ja tem `mexer_estoque` conta
-- tambem, senao ela mesma nao poderia bipar uma peca na propria contagem.
create or replace function privado.pode_contar()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.pode('contar_estoque') or public.pode('mexer_estoque');
$$;

-- --------------------------------------------------- troca nas tres funcoes

do $mig$
declare
  v_def text;
  v_alvo text;
  v_fn text;
begin
  foreach v_fn in array array[
    'public.bipar_no_inventario(uuid,text,text)',
    'public.desfazer_ultimo_bipe(uuid,uuid,text)',
    'public.declarar_vao_vazio(uuid,text,text)'
  ]
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);

    v_alvo := 'if not public.pode(''mexer_estoque'') then';
    if (select count(*) from regexp_matches(v_def, 'if not public\.pode\(''mexer_estoque''\) then', 'g')) <> 1 then
      raise exception 'ancora da permissao nao apareceu uma vez em %', v_fn;
    end if;

    execute replace(v_def, v_alvo, 'if not privado.pode_contar() then');
  end loop;
end;
$mig$;
