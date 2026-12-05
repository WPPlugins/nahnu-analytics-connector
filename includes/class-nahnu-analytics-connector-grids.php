<?php
/**
 * WP Grid Builder: how visitors filter, search and sort its grids, from the plugin's own browser
 * events (checked against WP Grid Builder 2.3.6: WP_Grid_Builder.on( 'init' ) gives each grid,
 * whose facets emit render, change, reset and fetched).
 *
 *   Filter used          filter (the facet's name), value (the choices' labels, or "min – max"), type, grid
 *   Grid search          query (up to 100 characters), filter, grid
 *   Grid sorted          sort (the option's label), grid
 *   Filters cleared      grid
 *   Grid: no results     filters ("Topic: Travel; Search: tart"), grid
 *
 * Each facet's change is sent once the visitor has stopped changing it for a moment (or leaves
 * the page), so a search typed letter by letter or a slider dragged counts once. Pagination, load
 * more, per page and result counts are not counted.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Grids {

	public static function installed(): bool {
		return defined( 'WPGB_VERSION' );
	}

	/**
	 * The footer statement: `d` is the document and `f(name, options)` records an event.
	 */
	public static function js(): string {
		return 'var gb=function(){var W=window.WP_Grid_Builder;if(!W||!W.on||gb.d)return;gb.d=1;'
			// Labels: a choice's text from the facet's own markup (without its count), else the value.
			. 'var tx=function(el){return el?(el.textContent||"").replace(/\\u00a0/g," ").replace(/\\s*\\(\\d[\\d,.]*\\)\\s*$/,"").trim():""},'
			. 'lb=function(h,v){if(!h||!h.querySelector)return v;var el=null;try{el=h.querySelector("[value=\\""+(window.CSS&&CSS.escape?CSS.escape(v):v)+"\\"]")}catch(x){}if(!el)return v;'
			. 'if(el.tagName==="OPTION")return tx(el)||v;var c=el.closest("[role=button],label,li");if(!c)return v;var l=c.querySelector("[class$=-label]");return tx(l||c)||v},'
			. 'skip={pagination:1,load_more:1,per_page:1,result_count:1,apply:1,reset:1,selection:1},'
			. 'at=function(i){if(!i||!i.facets||!i.facets.on||i.__kn)return;i.__kn=1;var F=i.facets,fc={},tm={},pend={},user=0,g=String((i.options&&i.options.id)||i.id||""),'
			. 'learn=function(x,h){if(x&&x.slug)fc[x.slug]={n:String(x.name||x.slug),t:String(x.type||""),h:h||(fc[x.slug]&&fc[x.slug].h)}},'
			. 'nm=function(s){return fc[s]?fc[s].n:s},'
			. 'val=function(s,v){var t=fc[s]?fc[s].t:"";v=(v||[]).map(String).filter(function(x){return x!==""});'
			. 'if(t==="range"||t==="number"||t==="date")return v.join(" – ");return v.map(function(x){return lb(fc[s]&&fc[s].h,x)}).join(", ")},'
			. 'go=function(s){var v=pend[s];delete pend[s];clearTimeout(tm[s]);if(!v)return;var t=fc[s]?fc[s].t:"",o={grid:g};'
			. 'if(t==="search"||t==="autocomplete"){var q=v.join(" ").trim().slice(0,100);if(!q)return;o.query=q;o.filter=nm(s).slice(0,80);f("Grid search",{p:o});return}'
			. 'var x=val(s,v);if(!x)return;if(t==="sort"){o.sort=x.slice(0,100);f("Grid sorted",{p:o});return}'
			. 'o.filter=nm(s).slice(0,80);o.value=x.slice(0,200);if(t)o.type=t;f("Filter used",{p:o})},'
			. 'cur=function(){var a={};try{a=F.getParams?F.getParams():{}}catch(x){}return Object.keys(a||{}).filter(function(s){var t=fc[s]?fc[s].t:"";return !skip[t]&&t!=="sort"}).map(function(s){return nm(s)+": "+val(s,a[s])}).join("; ").slice(0,200)};'
			. 'F.on("render",function(h,x){learn(x,h)});'
			. 'F.on("fetched",function(r){var fs=r&&r.facets;if(fs&&typeof fs==="object")Object.keys(fs).forEach(function(k){learn(fs[k])});'
			. 'if(!user||!r||r.posts===undefined)return;user=0;var p=r.posts,none=r.total===0||r.total==="0"||(typeof p==="string"?!p.trim()||p.indexOf("wpgb-no-result")>=0:Array.isArray(p)&&!p.length);'
			. 'if(none)f("Grid: no results",{p:{filters:cur(),grid:g}})});'
			. 'F.on("change",function(s,v){if(!s)return;var t=fc[s]?fc[s].t:"";if(skip[t])return;user=1;pend[s]=[].concat(v||[]);clearTimeout(tm[s]);tm[s]=setTimeout(function(){go(s)},t==="search"||t==="autocomplete"?2000:1200)});'
			. 'F.on("reset",function(){user=1;Object.keys(pend).forEach(function(s){delete pend[s];clearTimeout(tm[s])});f("Filters cleared",{p:{grid:g}})});'
			. 'addEventListener("pagehide",function(){Object.keys(pend).forEach(go)})};'
			. 'W.on("init",at);var all=W.instances||{};Object.keys(all).forEach(function(k){at(all[k])})};'
			. 'gb();addEventListener("wpgb.loaded",gb);d.addEventListener("DOMContentLoaded",gb);';
	}
}
