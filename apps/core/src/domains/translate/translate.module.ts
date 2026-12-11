import { Module } from '@nestjs/common';
import { TranslateController } from './api/translate.controller';
import { TranslateService } from './application/translate.service';
import { BergamotEngine } from './infrastructure/bergamot.engine';
import { ModelStore } from './infrastructure/model-store';

const minutes = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d) * 60_000;

/** Domain "translate": Bergamot translations on the Pi; core downloads the models and runs the engine in a worker thread. */
@Module({
  controllers: [TranslateController],
  providers: [
    TranslateService,
    { provide: ModelStore, useFactory: () => new ModelStore() },
    { provide: BergamotEngine, useFactory: () => new BergamotEngine({ idleMs: minutes(process.env.TRANSLATE_IDLE_MINUTES, 10) }) },
  ],
  exports: [TranslateService],
})
export class TranslateModule {}
