import { bot } from './botInstance.js';

import { registerPreferencesHandler } from './handlers/preferences.handler.js';
import { registerDigestPaginationHandler } from './handlers/digestPagination.handler.js';
import { registerDigestFeedbackHandler } from './handlers/digestFeedback.handler.js';
import { registerJobsHandler } from './handlers/jobs.handler.js';
import { registerStartHandler } from './handlers/start.handler.js';
import { registerSpecializationHandler } from './handlers/specialization.handler.js';
import { registerRegionHandler } from './handlers/region.handler.js';
import { registerExperienceStepHandler } from './handlers/experienceStep.handler.js';
import { registerConfirmationHandler } from './handlers/confirmation.handler.js';
import { registerSettingsHandler } from './handlers/settings.handler.js';
import { registerPauseResumeHandler } from './handlers/pauseResume.handler.js';
import { registerStopHandler } from './handlers/stop.handler.js';
import { registerHelpHandler } from './handlers/help.handler.js';

registerStartHandler(bot);
registerSpecializationHandler(bot);
registerRegionHandler(bot);
registerExperienceStepHandler(bot);
registerConfirmationHandler(bot);
registerDigestPaginationHandler(bot);
registerDigestFeedbackHandler(bot);
registerJobsHandler(bot);
registerSettingsHandler(bot);
registerPauseResumeHandler(bot);
registerStopHandler(bot);
registerHelpHandler(bot);
registerPreferencesHandler(bot);

export { bot };
