import { Module } from '@nestjs/common';
import { ModulesController } from './api/modules.controller';
import { ModulesEvents } from './modules.events';

/** Domain "modules": installed modules, their state, start/stop; /modules tells open browsers when it changed. */
@Module({ controllers: [ModulesController], providers: [ModulesEvents] })
export class ModulesModule {}
