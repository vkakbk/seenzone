import { saveProfile } from "@/app/list-actions";
import type { Profile } from "@/lib/profiles";
import { ActForm } from "./act-form";
import { COLOURS } from "./avatar";

export function ProfileForm({ me }: { me: Profile }) {
  const now = me.favourites.find((f) => f.poster && f.poster === me.picture);
  const choices = me.favourites.filter((f) => f.poster);
  return (
    <ActForm act={saveProfile} className="editor" keep>
      <fieldset className="swatches">
        <legend><b>Your colour</b></legend>
        {COLOURS.map(([hex, label], i) => <label key={hex} style={{ background: hex }} title={label}><input type="radio" className="sr" name="colour" value={i} defaultChecked={i === me.colour} /><span className="sr">{label}</span></label>)}
      </fieldset>
      {choices.length > 0 ? (
        <label><b>Your picture</b>
          <select name="picture" defaultValue={now ? `${now.type}:${now.id}` : ""}>
            <option value="">My first letter</option>
            {choices.map((f) => <option key={`${f.type}:${f.id}`} value={`${f.type}:${f.id}`}>Poster of {f.name}</option>)}
          </select>
        </label>
      ) : <p className="hint">Press Favourite on something you&apos;ve seen, and you can use its poster as your picture.</p>}
      <p><label className="check"><input type="checkbox" name="show" defaultChecked={me.shows_seen} /> Show what I&apos;ve seen and my ratings on my profile</label></p>
      <p className="hint">Off unless you turn it on. Your reviews and favourites always show.</p>
      <p><button className="button">Save profile</button></p>
    </ActForm>
  );
}
