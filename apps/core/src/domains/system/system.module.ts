import { Module } from '@nestjs/common';
import { BackupController } from './api/backup.controller';
import { ConsoleController } from './api/console.controller';
import { PackageController } from './api/package.controller';
import { SystemController } from './api/system.controller';
import { BackupService } from './application/backup.service';
import { CollectorService } from './application/collector.service';
import { HistoryService } from './application/history.service';
import { InternetService } from './application/internet.service';
import { PackageService } from './application/package.service';
import { UpdateService } from './application/update.service';
import { ConsoleStore } from './infrastructure/console.store';
import { SystemEvents } from './system.events';

/** Domain "system": the Pi's health, power, storage, network and containers. */
@Module({
  controllers: [SystemController, PackageController, BackupController, ConsoleController],
  providers: [CollectorService, HistoryService, InternetService, UpdateService, PackageService, BackupService, ConsoleStore, SystemEvents],
  exports: [CollectorService, InternetService, UpdateService, HistoryService],
})
export class SystemModule {}
