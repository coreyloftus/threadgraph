// The same complete, clash-free outfit paths feed recommendations and closet analytics.
const core = `
MATCH (base)-[p:PAIRS_WITH]-(bottom:Garment {slot:'bottom', available:true})
MATCH (bottom)-[q:PAIRS_WITH]-(shoe:Garment {slot:'footwear', available:true})
MATCH path=(base)<-[:LAYERS_OVER*0..2]-(shell:Garment)
WHERE all(n IN nodes(path) WHERE n.available)
WITH *, nodes(path) + [bottom, shoe] AS pieces
WHERE NOT EXISTS {
  MATCH (a:Garment)-[:CLASHES_WITH]->(b:Garment)
  WHERE a IN pieces AND b IN pieces
} AND NOT EXISTS {
  MATCH (layer:Garment)-[:HAS_COLOR]->(:Color)-[:CLASHES_WITH_COLOR]-(:Color)<-[:HAS_COLOR]-(bottom)
  WHERE layer IN nodes(path) AND layer <> base
}`;

type CandidateSlot =
  "base_top" | "bottom" | "footwear" | "outerwear" | "mid_layer";
export function catalogQuery(
  options: { virtualSlot?: CandidateSlot; capsule?: boolean } = {},
) {
  const variable =
    options.virtualSlot &&
    {
      base_top: "base",
      bottom: "bottom",
      footwear: "shoe",
      outerwear: "shell",
      mid_layer: "nodes(path)[1]",
    }[options.virtualSlot];
  return `MATCH (base:Garment {slot:'base_top', available:true})
${core}
${variable ? `WITH * WHERE ${variable}.id IN $virtualIds` : ""}
WITH *, [(base)-[:SUITS]->(o:Occasion) WHERE
 ${options.capsule ? "o.name IN $occasions AND " : ""}all(g IN pieces WHERE EXISTS { MATCH (g)-[:SUITS]->(o) }) | o.name] AS occasions,
 [(shell)-[:WEIGHT_FOR]->(w:WeatherBand) WHERE
 ${options.capsule ? "w.name IN $weathers AND " : ""}EXISTS { MATCH (bottom)-[:WEIGHT_FOR]->(w) }
 AND EXISTS { MATCH (shoe)-[:WEIGHT_FOR]->(w) }
 AND ((w.name='cold' AND shell.slot='outerwear')
 OR (w.name='cool' AND shell.slot IN ['outerwear','mid_layer'])
 OR (w.name='mild' AND (shell.slot<>'outerwear' OR shell.fabricWeight='light'))
 OR (w.name IN ['warm','hot'] AND shell.slot='base_top' AND shell.fabricWeight<>'heavy')) | w.name] AS weathers
WHERE size(occasions)>0 AND size(weathers)>0
${
  options.capsule
    ? `CALL (pieces) {
 UNWIND pieces AS a
 MATCH (a)-[r:PAIRS_WITH]->(b) WHERE b IN pieces
 RETURN sum(r.score) AS pairStrength
}`
    : ""
}
RETURN [n IN pieces | n.id] AS ids,occasions,weathers${options.capsule ? ", 2.0*pairStrength/(size(pieces)*(size(pieces)-1)) AS density" : ""}`;
}

export function recommendQuery(anchored: boolean, accessory: boolean) {
  const ranking =
    "outfit.layerMatch DESC, outfit.occasionMatches=size(outfit.ids) DESC, outfit.weatherMatches=size(outfit.ids) DESC, outfit.total DESC, outfit.ids";
  const seed = anchored
    ? `MATCH (anchor:Garment {id:$anchor, available:true}), (base:Garment {slot:'base_top',available:true})
WITH anchor, base`
    : `MATCH (base:Garment)
SEARCH base IN (VECTOR INDEX garment_embed FOR $queryVector WHERE base.available = true AND base.slot = 'base_top' LIMIT 30)
SCORE AS similarity`;
  return `${seed}
${core}
${
  anchored
    ? accessory
      ? `MATCH (anchor)-[:PAIRS_WITH]-(bottom)
WHERE NOT EXISTS { MATCH (anchor)-[:CLASHES_WITH]-(n) WHERE n IN pieces }`
      : "WITH * WHERE anchor IN pieces"
    : ""
}
WITH *, ${accessory ? "pieces + [anchor]" : "pieces"} AS garments
WHERE ($weather <> 'warm' AND $weather <> 'hot' OR (size(nodes(path)) = 1 AND base.fabricWeight <> 'heavy'))
  AND ($rain OR $weather <> 'mild' OR shell.slot <> 'outerwear' OR shell.fabricWeight = 'light')
OPTIONAL MATCH (shell)-[prop:PROPORTION_PAIRS]->(bottom)
OPTIONAL MATCH (base)-[:HAS_COLOR]->(:Color)-[h:HARMONIZES_WITH]->(:Color)<-[:HAS_COLOR]-(bottom)
WITH base,bottom,shoe,shell,path,garments,p,q,prop,max(h.strength) AS harmony
CALL (garments) {
 UNWIND garments AS g
 OPTIONAL MATCH (g)-[:SUITS]->(o:Occasion {name:$occasion})
 OPTIONAL MATCH (g)-[:WEIGHT_FOR]->(w:WeatherBand {name:$weather})
 OPTIONAL MATCH (g)<-[:INCLUDES]-(:Outfit)-[:WORN_ON]->(event:WearEvent)
 WITH g,o,w,max(event.date) AS lastWear
 RETURN avg(vector.similarity.cosine(g.embedding,$queryVector))*20 AS vibe, count(o) AS occasionMatches,count(w) AS weatherMatches,
 sum(CASE WHEN lastWear >= $cutoff THEN 1 ELSE 0 END) AS recent
}
CALL (garments) {
 UNWIND garments AS a
 OPTIONAL MATCH (a)-[r:WORN_WITH|USER_LIKES_PAIR]->(b) WHERE b IN garments
 RETURN sum(CASE WHEN type(r)='USER_LIKES_PAIR' THEN r.count ELSE CASE WHEN r.avgRating>=4 THEN r.avgRating/5.0 ELSE 0 END END) AS affinity
}
CALL (path,bottom) {
 UNWIND nodes(path) AS layer
 OPTIONAL MATCH (layer)-[pair:PAIRS_WITH]-(bottom) WHERE layer.slot IN ['mid_layer','outerwear']
 RETURN sum(pair.score) AS layerStrength
}
WITH *, (p.score+q.score+coalesce(layerStrength,0)+coalesce(harmony,0))*6 AS color,
 reduce(s=0.0,r IN relationships(path) | s+r.score)*4 AS fitEase,
 coalesce(prop.score,0)*8 AS proportion,
 CASE WHEN affinity > 5 THEN 5 ELSE affinity END AS history,
 recent*7 AS recencyPenalty,
 CASE WHEN $rain AND shell.waterResistant AND shell.slot IN ['outerwear','mid_layer'] THEN 10 ELSE 0 END AS rainBoost,
 CASE WHEN $weather='cold' AND shell.slot='outerwear' THEN 2
 WHEN ($weather IN ['cool','cold'] OR $rain) AND shell.slot IN ['outerwear','mid_layer'] THEN 1 ELSE 0 END AS layerMatch
WITH *, (occasionMatches+weatherMatches)*4.0/size(garments) AS context
WITH [base.id,bottom.id,CASE WHEN shell.slot='outerwear' THEN shell.id ELSE null END] AS combo,
 {bottomId:bottom.id, outerwearId:CASE WHEN shell.slot='outerwear' THEN shell.id ELSE null END, ids:[g IN garments | g.id], vibe:vibe,color:color,fitEase:fitEase,proportion:proportion,history:history,
 recencyPenalty:recencyPenalty,rainBoost:rainBoost,context:context,occasionMatches:occasionMatches,
 weatherMatches:weatherMatches,layerMatch:layerMatch,
 total:vibe+color+fitEase+proportion+history+rainBoost+context-recencyPenalty} AS outfit
ORDER BY ${ranking}
WITH combo,head(collect(outfit)) AS outfit
RETURN outfit ORDER BY ${ranking} SKIP $offset LIMIT $limit`;
}
