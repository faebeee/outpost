import { Module } from '@nestjs/common';
import { NetworkController } from './api/network.controller';
import { NetworkService } from './application/network.service';

/**
 * Domain "network": the Pi's interfaces and each Wi-Fi interface's job (join
 * a network or run a hotspot), applied by root's Wi-Fi helper (host/wifi)
 * through the module's data folder; no container.
 */
@Module({
  controllers: [NetworkController],
  providers: [NetworkService],
  exports: [NetworkService],
})
export class NetworkModule {}
