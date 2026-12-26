import mongoose, { Schema, type Document, type Types } from 'mongoose'
import type { PreconRound, PreconSettings } from '@/lib/precon-pairing'

export interface IPreconTournament extends Document {
  storeId: Types.ObjectId
  names: string[]
  rounds: PreconRound[]
  settings: PreconSettings
  closed: boolean
  tieOrder: number[]
  dropped: boolean[]
  droppedRound: Array<number | null>
  createdAt: Date
  updatedAt: Date
}

const PreconTournamentSchema = new Schema<IPreconTournament>(
  {
    storeId: {
      type: Schema.Types.ObjectId,
      ref: 'Store',
      required: true
    },
    names: {
      type: [String],
      required: true,
      default: []
    },
    rounds: {
      type: Schema.Types.Mixed,
      required: true,
      default: []
    },
    settings: {
      type: Schema.Types.Mixed,
      required: true
    },
    closed: {
      type: Boolean,
      required: true,
      default: false
    },
    tieOrder: {
      type: [Number],
      required: true,
      default: []
    },
    dropped: {
      type: [Boolean],
      required: true,
      default: []
    },
    droppedRound: {
      type: [Schema.Types.Mixed],
      required: true,
      default: []
    }
  },
  { timestamps: true, strict: true, collection: 'precontournaments' }
)

PreconTournamentSchema.index({ storeId: 1 }, { unique: true })

if (mongoose.models.PreconTournament) {
  delete mongoose.models.PreconTournament
}

export default mongoose.model<IPreconTournament>(
  'PreconTournament',
  PreconTournamentSchema
)
