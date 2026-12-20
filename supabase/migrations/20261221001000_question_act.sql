-- One round trip per click: do what the student asked and return the question as they may now see
-- it. Before, the website made two calls one after the other, which felt like a page reload.
create function public.question_act(p_question uuid, p_intent text, p_what text default null,
  p_answer jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  case p_intent
    when 'submit' then perform public.submit_answer(p_question, p_answer);
    when 'hint' then perform public.show_hint(p_question);
    when 'reveal' then perform public.request_reveal(p_question, p_what);
    when 'refresh' then null;
    else raise exception 'Unknown request';
  end case;
  return public.get_question(p_question);
end $$;

revoke all on function public.question_act(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.question_act(uuid, text, text, jsonb) to authenticated;
