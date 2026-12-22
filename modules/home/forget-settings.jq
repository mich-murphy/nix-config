def forget($old; $new):
  reduce ($old | keys[]) as $key (.;
    if has($key) | not then .
    else
      ($new | has($key)) as $declared
      | (.[$key] | type) as $type
      | if $type == "object" and ($old[$key] | type) == "object" then
          .[$key] |= forget($old[$key]; $new[$key] | if type == "object" then . else {} end)
          | if .[$key] == {} and ($declared | not) then del(.[$key]) else . end
        elif $type == "array" and ($old[$key] | type) == "array" then
          .[$key] -= ($old[$key] - ($new[$key] | if type == "array" then . else [] end))
          | if .[$key] == [] and ($declared | not) then del(.[$key]) else . end
        elif ($declared | not) and .[$key] == $old[$key] then del(.[$key])
        else . end
    end);
$dynamic | forget($ENV.previouslyDeclared | fromjson; $static)
