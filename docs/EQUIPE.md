# Aba Equipe e logins por pessoa

## Quem vê o quê

| Quem | Login | Abas | Na Equipe vê e cria tarefas para |
| --- | --- | --- | --- |
| Isabelle e Richard | login da equipe (e-mail), igual antes | todas, sem mudança | a própria raia (a troca Isabelle/Richard vale aqui também) |
| Pastor Wesley | CPF + senha | Equipe + todas as outras **só para ver** | todo mundo, inclusive ele |
| Hiago | CPF + senha | só Equipe | ele, Isabelle, Richard, Nicolas |
| Rosângela | CPF + senha | só Equipe | ela, Mariana, Nádia |
| Mariana, Nicolas, Nádia | CPF + senha | só Equipe | só a própria |

As raias de quem a pessoa não acompanha aparecem trancadas, só com o número de tarefas abertas.
Quem recebe uma tarefa pode editar e marcar como feita, mas não apagar. Quem criou, ou quem cuida da pessoa, pode apagar.
Tarefa que chega para Isabelle/Richard fica só na Equipe; o botão "Adicionar às minhas Tarefas" copia para a aba Tarefas no dia escolhido.

Tudo isso é garantido no banco (RLS), não só na tela. Migração: `supabase/migrations/20261211170000_equipe_multiusuario.sql`.
Quem cuida de quem fica na tabela `team_access` (manager_id → person_id). O pastor tem `is_pastor = true` em `team_people`.

## Login

- A pessoa digita o CPF e a senha. O app transforma o CPF num e-mail escondido (hash), então o CPF não fica em texto no banco.
- **Primeiro acesso:** na tela de login, "Primeiro acesso? Crie a sua senha". Funciona só para CPF já cadastrado e que ainda não tem senha.
  Ninguém precisa mandar senha no chat. A função que cria a conta é a Edge Function `central-primeiro-acesso` (fonte em `supabase/functions/`).
- **Esqueceu a senha:** zere pelo CPF (abaixo) e a pessoa faz o "Primeiro acesso" de novo.

## Comandos (SQL editor do Supabase, ou pelo assistente)

Cadastrar ou trocar o CPF de alguém (libera o primeiro acesso):

```sql
select public.central_admin_set_cpf('Rosângela', '00000000000');
```

Zerar a senha (a pessoa cria outra em "Primeiro acesso"):

```sql
select public.central_admin_reset_cpf('00000000000');
```

Remover CPF e login de alguém:

```sql
select public.central_admin_remove_cpf('Rosângela');
```

Nova pessoa e quem cuida dela:

```sql
insert into public.team_people (name, short_name, sort) values ('Nome Completo', 'Apelido', 90);
insert into public.team_access (manager_id, person_id)
select m.id, p.id from public.team_people m, public.team_people p where m.name = 'Rosângela' and p.name = 'Nome Completo';
```

Essas funções só rodam com a service role ou no SQL editor (o app não consegue chamar).
Também dá pelo terminal: `python3 scripts/central_admin.py cpf "Rosângela"` / `reset` / `remover "Nome"` (pede o CPF escondido).
**Nunca coloque CPF neste repositório.**

## Manter o banco acordado

`.github/workflows/keepalive.yml` grava um ping (`central_ping`) duas vezes por dia, para o plano grátis do Supabase não pausar a Central.
O último ping fica em `central_heartbeat`.

## Atualização 11/12 (v2)

- Isabelle também cuida do Richard na Equipe (`team_access`: Isabelle → Richard).
- As raias são abertas: todo mundo vê as tarefas dos outros, só para ler se não cuida da pessoa, não recebeu e não criou.
- No formulário, "Quem vê": **Aberta** (padrão) ou **Trancada**. Trancada aparece só como cadeado para quem não recebe, não criou, não cuida e não é o pastor. Garantido no banco (`team_can_see`, `team_board`).
- Ordem das raias: a própria primeiro, depois as outras em ordem alfabética.
- O login da equipe avisa qual raia está usando (troca Isabelle/Richard) com `core_set_acting`.
- Migração: `supabase/migrations/20261211195500_equipe_tarefas_abertas.sql`.

## Atualização 11/12 (v3)

- Cada pessoa vê só a própria raia e as raias de quem ela cuida. As outras pessoas não aparecem, nem o nome. Garantido no banco (`team_can_view_person`, RLS de `team_people`, `team_access` e `team_tasks`, `team_board`).
- Pastor Wesley vê todo mundo (a própria primeiro, depois em ordem alfabética). Rosângela vê ela, Mariana e Nádia. Hiago vê ele, Isabelle, Richard e Nicolas. O login compartilhado Isabelle/Richard vê as duas raias.
- Passar tarefa: só para si ou para quem a pessoa cuida (o pastor para todos).
- Saiu a opção "Trancada" do formulário.
- Celular: a tela dos membros volta a rolar para baixo; botões de formato da Fábrica com espaço; tabelas largas das Análises rolam dentro do cartão.
- Migração: `supabase/migrations/20261211201000_equipe_raias_restritas.sql`.

## Fase 2 (11/12)

- **Equipe:** cabeçalho "Olá, [nome]" com o resumo do dia (tarefas para hoje e próxima reunião). As tarefas ficam em **Hoje** (inclui as atrasadas), **Esta semana** e **Depois**; atrasada fica com borda e data em laranja. Cada raia é um cartão que abre e fecha. Botão **+** laranja embaixo, para criar **Tarefa** ou **Reunião**.
- **Reuniões:** título, data, hora, local ou link, participantes. Atalho "Toda a equipe" para o pastor; os outros gestores veem "Todos que eu acompanho" (só podem convidar a si e quem acompanham). A reunião aparece na raia de cada participante com ícone de pessoas e a hora (só a próxima data; as outras ficam na Agenda).
- Quem cria reunião: Pastor Wesley, Rosângela, Hiago e o login Isabelle/Richard (gestores), garantido no banco (`team_is_manager`).
- **Repetir:** toda semana (no dia da semana da data), a cada 15 dias ou todo mês. "Pular esta data" tira só uma data da série.
- **Pauta e ata:** pauta antes, ata e decisões depois. Participantes leem; quem organiza edita. Em série, cada data tem a sua pauta e ata.
- **Checklist** dentro da tarefa, com barra de progresso no cartão.
- **Agenda** (aba nova, também para os membros): calendário do mês com reuniões, prazos de tarefas e aniversários; tocar num dia lista o que tem nele. Mesmas regras de visão da Equipe.
- **Aniversários:** lista própria (`team_birthday_list`, nome + dia/mês), porque inclui pessoas que não são da equipe. Todos veem; gestores e Isabelle adicionam, editam e tiram. Cadastrados: Richard 12/01, Pastor Wesley 02/02, Isabelle 23/03, Pastor Oscar 29/03, Isabely (filha do Pr. Wesley) 10/05, Rosângela 18/05, Mariana 29/05, Hiago 07/07, Luzeni 03/12. Faltam Nicolas e Nádia.
- **Resumo da semana:** seção na Equipe, aberta às segundas, com o que cada pessoa visível fez na semana passada e o que está atrasado.
- Migrações: `20261211203000_equipe_fase2.sql`, `20261211204500_agenda_aniversarios.sql`, `20261211205000_reunioes_retorno_insert.sql`.

## Fase 3 (11/12)

- **Equipe no visual da aba Tarefas:** data por extenso, "Olá, [nome]" com o resumo do dia, bloco azul **Hoje** só com os itens de hoje (tarefas e reuniões) e **Próximas tarefas** embaixo. As raias longas que abriam e fechavam saíram. O **+**, as reuniões, o checklist e o **Resumo da semana** continuam.
- **Gestores** (Pastor, Rosângela, Hiago) veem o próprio dia em cima e, embaixo, **Minha equipe**: um cartão por pessoa com nome, quantas tarefas hoje e quantas atrasadas. Tocar no cartão abre o dia dessa pessoa no mesmo visual, com o botão "Voltar para a equipe".
- **Isabelle e Richard:** no lugar das tarefas, aparece só o botão **Ver tarefas**, que leva à aba Tarefas na pessoa certa. O cartão deles em Minha equipe também leva à aba Tarefas. O **+** continua nos cartões deles (para quem cuida deles).
- **Sugestão de tarefa:** quando o pastor, o Hiago ou a Isabelle (para o Richard) usa o **+** para Isabelle ou Richard, o formulário pede a "Data sugerida" e cria uma sugestão (`team_suggestions`), não uma tarefa. Na aba Tarefas aparece um cartão **Importante**: "[quem deu] deu essa tarefa pra você", título, detalhes e "Sugeriu encaixar no dia DD/MM", com **Adicionar nesse dia** e **Mudar data**. Depois de adicionar, a tarefa entra na aba Tarefas dessa pessoa e o aviso some. Quem sugeriu vê a situação na Equipe ("Esperando resposta" ou "Aceita, no dia DD/MM") e pode cancelar uma sugestão pendente. O login Isabelle/Richard não sugere para si mesmo.
- **Reuniões** de Isabelle e Richard aparecem na aba Tarefas (bloco Hoje e agenda).
- **Hiago** vê a aba Tarefas só para leitura (`tarefas_viewer`), para o "Ver tarefas" funcionar. As outras abas continuam fechadas para ele. Rosângela e os membros não veem a aba Tarefas.
- **Aniversários na Agenda:** a lista escrita saiu. O dia com aniversário ganha 🎂 no calendário e, ao tocar no dia, aparece o nome. Gestores e Isabelle editam pelo "Editar aniversários" dentro do dia.
- Migração: `20261211210000_equipe_fase3.sql`.
