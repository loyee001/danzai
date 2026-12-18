// Playback, not the scene clock, unlocks this local preview's one reward.
export class RewardedAdSession {
 constructor(video) {
  this.video = video;
  this.claimed = false;
  this.cancelled = false;
  this.finished = false;
 }

 get ready() {
  return this.finished && !this.cancelled && !this.claimed;
 }

 finish(visible) {
  const {ended, duration, played, error} = this.video;
  if (this.cancelled || this.claimed || error || !visible || !ended) return false;
  if (!Number.isFinite(duration) || duration <= 0) return false;

  // A seek to the last frame also fires ended. Check continuous coverage,
  // allowing for the small timestamp gaps some decoders leave after a pause.
  let watched = 0;
  for (let i = 0; i < played.length; i++) {
   if (played.start(i) > watched + 0.1) return false;
   watched = played.end(i);
  }
  this.finished = watched >= duration - 0.1;
  return this.finished;
 }

 claim() {
  if (!this.ready) return false;
  this.claimed = true;
  return true;
 }

 cancel() {
  if (this.cancelled) return;
  this.cancelled = true;
  this.video.pause();
  this.video.removeAttribute('src');
  this.video.load();
 }
}
