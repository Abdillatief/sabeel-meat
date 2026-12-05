/*
 * Sabeel Meet — server-side behavior.
 * The embedded Sabeel UI draws every control, so Jitsi's own toolbar,
 * invite, lobby and prejoin surfaces are disabled here as a second layer.
 */

config.toolbarButtons = [];
config.disableInviteFunctions = true;
config.disableDeepLinking = true;
config.disableNotifications = true;
config.disableRecordAudioNotification = true;

config.prejoinConfig = { enabled: false, hideDisplayName: true, showHangUp: false };
config.welcomePage = { disabled: true };
config.lobby = { autoKnock: true, enableChat: false, showHangUp: false };
config.securityUi = { hideLobbyButton: true, disableLobbyPassword: true };

config.startWithAudioMuted = true;
config.startWithVideoMuted = true;
config.liveStreamingEnabled = false;
config.notifications = [];
