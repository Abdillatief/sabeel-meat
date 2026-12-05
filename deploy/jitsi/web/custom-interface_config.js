/*
 * Sabeel Meet — server-side branding.
 * The Jitsi web container appends this file to interface_config.js on every
 * start, so these values survive restarts and upgrades. Client-side
 * configOverwrite alone cannot remove the watermark on public instances.
 */

interfaceConfig.APP_NAME = 'Sabeel Meet';
interfaceConfig.NATIVE_APP_NAME = 'Sabeel Meet';
interfaceConfig.PROVIDER_NAME = 'Sabeel';

interfaceConfig.SHOW_JITSI_WATERMARK = false;
interfaceConfig.JITSI_WATERMARK_LINK = '';
interfaceConfig.SHOW_WATERMARK_FOR_GUESTS = false;
interfaceConfig.SHOW_POWERED_BY = false;
interfaceConfig.SHOW_PROMOTIONAL_CLOSE_PAGE = false;
interfaceConfig.MOBILE_APP_PROMO = false;
interfaceConfig.HIDE_DEEP_LINKING_LOGO = true;

interfaceConfig.DISABLE_JOIN_LEAVE_NOTIFICATIONS = true;
interfaceConfig.DISABLE_PRESENCE_STATUS = true;
interfaceConfig.LANG_DETECTION = false;
interfaceConfig.RECENT_LIST_ENABLED = false;
interfaceConfig.DEFAULT_BACKGROUND = '#121212';

interfaceConfig.DEFAULT_LOGO_URL = '__APP_URL__/sabeel-icon.svg';
interfaceConfig.DEFAULT_WELCOME_PAGE_LOGO_URL = '__APP_URL__/sabeel-icon.svg';

// Welcome-page app-store footer is not covered by MOBILE_APP_PROMO.
(function () {
  var style = document.createElement('style');
  style.textContent =
    '.welcome-footer,.welcome-footer--row-1,.welcome-footer-row-block{display:none!important;}';
  document.head.appendChild(style);
})();
