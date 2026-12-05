<?php
/**
 * Form sends from the popular form plugins, as "Form: <title>" with the plugin and form number in
 * the "form" property ("WPForms #12"). Each plugin's own success signal in the browser (checked
 * against each plugin's source), and the confirmation a page shows after a send without AJAX.
 *
 * Titles: most plugins do not give the form's title in the browser, so the forms this page shows
 * are noted while it is built (from their shortcodes and blocks) and their titles printed with the
 * listeners. A form loaded later (a popup) is named after its heading when it has one, else
 * "<plugin> #<id>".
 *
 * Contact Form 7, WPForms, Gravity Forms, Elementor, Fluent Forms (with conversational forms),
 * SureForms, Formidable, Ninja Forms, Forminator and MetForm.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Forms {

	/** @var array<string, string> "<plugin>:<id>" => title, for the forms on this page. */
	private array $seen = array();

	public function boot(): void {
		add_filter( 'do_shortcode_tag', array( $this, 'scan' ), 20, 1 );
		add_filter( 'render_block', array( $this, 'scan' ), 20, 1 );
		add_filter( 'elementor/widget/render_content', array( $this, 'scan' ), 20, 1 );
	}

	/**
	 * The form plugins installed and active here, by name.
	 *
	 * @return list<string>
	 */
	public static function installed(): array {
		$have = array(
			'Contact Form 7'  => defined( 'WPCF7_VERSION' ),
			'WPForms'         => defined( 'WPFORMS_VERSION' ),
			'Gravity Forms'   => class_exists( 'GFForms' ),
			'Fluent Forms'    => defined( 'FLUENTFORM_VERSION' ),
			'SureForms'       => defined( 'SRFM_VER' ) || defined( 'SRFM_SLUG' ),
			'Formidable'      => class_exists( 'FrmAppHelper' ),
			'Ninja Forms'     => class_exists( 'Ninja_Forms' ),
			'Forminator'      => defined( 'FORMINATOR_VERSION' ),
			'MetForm'         => defined( 'METFORM_VERSION' ),
			'Elementor forms' => defined( 'ELEMENTOR_PRO_VERSION' ),
		);
		return array_keys( array_filter( $have ) );
	}

	/**
	 * Notes the forms in a piece of the page (a shortcode's or a block's HTML), by the markers each
	 * plugin puts on its form. Returns the HTML unchanged.
	 *
	 * @param mixed $html
	 * @return mixed
	 */
	public function scan( $html ) {
		if ( ! is_string( $html ) || '' === $html || count( $this->seen ) > 60 ) {
			return $html;
		}
		$found = array(
			'cf7'        => '/data-wpcf7-id="(\d+)"/',
			'wpforms'    => '/data-formid="(\d+)"|id="wpforms-confirmation-(\d+)"/',
			'fluent'     => '/data-form_id="(\d+)"/',
			'formidable' => '/id="frm_form_(\d+)_container"/',
			'ninja'      => '/id="nf-form-(\d+)-cont"/',
			'forminator' => '/id="forminator-module-(\d+)"/',
			'metform'    => '/class="[^"]*mf-form-wrapper[^"]*"[^>]*data-form-id="(\d+)"|data-form-id="(\d+)"[^>]*class="[^"]*mf-form-wrapper/',
		);
		foreach ( $found as $plugin => $re ) {
			if ( ! preg_match_all( $re, $html, $m ) ) {
				continue;
			}
			foreach ( array_filter( array_merge( $m[1], $m[2] ?? array() ) ) as $id ) {
				$key = $plugin . ':' . (int) $id;
				if ( ! isset( $this->seen[ $key ] ) ) {
					$this->seen[ $key ] = self::title( $plugin, (int) $id );
				}
			}
		}
		return $html;
	}

	/** A form's title from its plugin ('' when unknown). */
	public static function title( string $plugin, int $id ): string {
		$title = '';
		try {
			switch ( $plugin ) {
				case 'cf7':
				case 'wpforms':
				case 'metform':
					$title = (string) get_the_title( $id );
					break;
				case 'fluent':
					global $wpdb;
					$title = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT title FROM %i WHERE id = %d', $wpdb->prefix . 'fluentform_forms', $id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
					break;
				case 'formidable':
					$title = class_exists( 'FrmForm' ) && method_exists( 'FrmForm', 'getName' ) ? (string) FrmForm::getName( $id ) : '';
					break;
				case 'ninja':
					if ( function_exists( 'Ninja_Forms' ) ) {
						$form  = Ninja_Forms()->form( $id )->get();
						$title = is_object( $form ) && method_exists( $form, 'get_setting' ) ? (string) $form->get_setting( 'title' ) : '';
					}
					break;
				case 'forminator':
					$title = function_exists( 'forminator_get_form_name' ) ? (string) forminator_get_form_name( $id ) : '';
					break;
			}
		} catch ( \Throwable $e ) {
			$title = '';
		}
		return mb_substr( trim( html_entity_decode( wp_strip_all_tags( $title ), ENT_QUOTES, 'UTF-8' ) ), 0, 80 );
	}

	/** @return array<string, string> The forms seen on this page with a title. */
	public function titles(): array {
		return array_filter( $this->seen );
	}

	/**
	 * The footer JS: one listener per plugin. Runs where `d` is the document and `f(name, options)`
	 * records an event; $sure holds SureForms' titles (post id => title).
	 *
	 * @param array<int|string, string> $sure
	 */
	public function js( array $sure = array() ): string {
		$names = wp_json_encode( (object) $this->titles(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT );
		$js    = // t(title, plugin label): one send, named after the form (or its plugin and number).
			'var nm=' . $names . ',fl={},t=function(n,p){f("Form: "+(n||p||"form").toString().slice(0,80),p?{p:{form:p}}:undefined)},'
			// A form by plugin and number: its title if this page showed it, else a heading inside it, else "<plugin> #<id>".
			. 'ft=function(k,label,id,el,h){if(!id)return t("",label);var key=k+":"+id,n=nm[key]||"";if(!n&&el&&h){var x=el.querySelector?el.querySelector(h):null;n=x?x.textContent.trim():""}'
			// One send per form within 3 seconds (some plugins say it twice).
			. 'var now=Date.now();if(fl[key]&&now-fl[key]<3000)return;fl[key]=now;t(n||label+" #"+id,label+" #"+id)},'
			. 'pi=function(v){var n=parseInt(v,10);return n>0?n:0},jq=window.jQuery;'
			// Contact Form 7: wpcf7mailsent bubbles from the form (only for a sent message).
			. 'd.addEventListener("wpcf7mailsent",function(e){var w=e.target&&e.target.closest?e.target.closest(".wpcf7"):null;ft("cf7","Contact Form 7",pi(e.detail&&e.detail.contactFormId),w,"")});'
			// SureForms: a DOM event on the document; formId is "srfm-form-<post id>".
			. 'var sn=' . wp_json_encode( (object) $sure, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';'
			. 'd.addEventListener("srfm_form_submission_success",function(e){var i=e.detail&&e.detail.formId?String(e.detail.formId).replace("srfm-form-",""):"",el=i?d.getElementById("srfm-form-"+i):null,c=el&&el.closest?el.closest(".srfm-form-container"):null,h=c?c.querySelector(".srfm-form-title"):null,n=sn[i]||(h?h.textContent.trim():"");t(n||"SureForms"+(i?" #"+i:""),n&&i?"SureForms #"+i:"")});'
			// Fluent Forms, conversational: a native event on <body> (normal forms: the jQuery one below).
			// (A normal form's send also reaches <body> without a form number: only numbered ones count here.)
			. 'd.body&&d.body.addEventListener("fluentform_submission_success",function(e){var x=e.detail||{},i=pi((x.config&&x.config.id)||x.form_id);if(i)ft("fluent","Fluent Forms",i,x.form,"legend.ff_screen_reader_title")});'
			. 'if(jq){'
			// WPForms: on the form, before its confirmation replaces it.
			. 'jq(d).on("wpformsAjaxSubmitSuccess",function(e,r){var el=e.target&&e.target.closest?e.target.closest("[data-formid]"):null;ft("wpforms","WPForms",pi(el?el.getAttribute("data-formid"):r&&r.data&&r.data.form_id),el,".wpforms-title")});'
			// Gravity Forms and Elementor: as before.
			. 'jq(d).on("gform_confirmation_loaded",function(e,id){ft("gravity","Gravity Forms",pi(id),null,"")});'
			. 'jq(d).on("submit_success",function(e){var el=e.target&&e.target.querySelector?e.target.querySelector("[name=form_id]"):null;t("","Elementor"+(el?" "+el.value:""))});'
			// Fluent Forms: jQuery on <body> after a send (config.id).
			// Fluent also sends it as a native event on the document, which reaches this listener too
			// without the data (it is in the event's detail): the same form within 3 seconds counts once.
			. 'jq(d).on("fluentform_submission_success",function(e,x){var y=x||(e.originalEvent&&e.originalEvent.detail)||{},el=y.form&&(y.form[0]||y.form);ft("fluent","Fluent Forms",pi(y.config&&y.config.id),el,"legend.ff_screen_reader_title")});'
			// Formidable: frmFormComplete (a message shown) or frmBeforeFormRedirect, with the form element.
			. 'jq(d).on("frmFormComplete frmBeforeFormRedirect",function(e,el){var i=el&&el.querySelector?el.querySelector("input[name=form_id]"):null;ft("formidable","Formidable",pi(i&&i.value),el,"h3.frm_form_title")});'
			// Forminator: on the form, only for a successful send.
			. 'jq(d).on("forminator:form:submit:success",function(e,fd){var el=e.target;ft("forminator","Forminator",pi((el&&el.getAttribute&&el.getAttribute("data-form-id"))||(fd&&fd.get&&fd.get("form_id"))),el,"")});'
			// MetForm: on the form's wrapper, after any send: block forms only on success; classic ones say it in the status. A payment-first form is not sent yet.
			. 'jq(d).on("metform/after_submit",function(e,p){var w=e.target&&e.target.closest?e.target.closest("[data-form-id]"):null,r=p&&p.response||{};if(!w)return;var blk=w.className.indexOf("mfb-form")>=0;if(!blk&&!(r.status&&+r.status))return;if(r.data&&r.data.payment_data)return;ft("metform","MetForm",pi(w.getAttribute("data-form-id")),w,"")});'
			// Ninja Forms: its own radio after each response; a send is one without errors, not halted and not a preview.
			. 'var nh=function(){if(nh.d||!window.nfRadio)return;nh.d=1;nfRadio.channel("forms").on("submit:response",function(r,s,x,id){r=r||{};var dt=r.data||{};if((r.errors&&Object.keys(r.errors).length)||dt.halt||(dt.settings&&dt.settings.is_preview))return;var i=pi(dt.form_id||id),n=dt.settings&&dt.settings.title;if(n&&i)nm["ninja:"+i]=String(n);ft("ninja","Ninja Forms",i,null,"")})};nh();jq(d).on("nfFormReady",nh);'
			. '}'
			// Sent without AJAX: the confirmation the reloaded page shows.
			. 'var rl=function(){'
			. 'd.querySelectorAll(".wpcf7[data-wpcf7-id] form[data-status=sent]").forEach(function(x){var w=x.closest(".wpcf7");ft("cf7","Contact Form 7",pi(w.getAttribute("data-wpcf7-id")),w,"")});'
			. 'd.querySelectorAll("[id^=wpforms-confirmation-]").forEach(function(x){var m=/^wpforms-confirmation-(\d+)$/.exec(x.id);if(m)ft("wpforms","WPForms",pi(m[1]),null,"")});'
			. 'd.querySelectorAll("[id^=frm_form_][id$=_container] .frm_message").forEach(function(x){var c=x.closest("[id$=_container]"),m=c&&/frm_form_(\\d+)_/.exec(c.id);ft("formidable","Formidable",pi(m&&m[1]),c,"h3.frm_form_title")});'
			. 'd.querySelectorAll("form.forminator-custom-form[data-form-id] .forminator-response-message.forminator-success").forEach(function(x){var el=x.closest("form");ft("forminator","Forminator",pi(el.getAttribute("data-form-id")),el,"")})'
			. '};d.readyState==="loading"?d.addEventListener("DOMContentLoaded",rl):rl();';
		return $js;
	}
}
