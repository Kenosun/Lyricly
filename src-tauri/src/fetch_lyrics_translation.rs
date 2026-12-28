use musixmatch_inofficial::{
    models::{TrackId, TranslationList},
    MusixmatchBuilder,
};

#[tauri::command(async)]
pub async fn fetch_lyrics_translation(
    commontrack_id: u64,
    language: String,
) -> Result<Option<TranslationList>, ()> {
    let client = MusixmatchBuilder::new().build().map_err(|_| ())?;
    let track_id = TrackId::Commontrack(commontrack_id);

    if let Ok(translated_lyrics) = client.track_lyrics_translation(track_id, &language).await {
        return Ok(Some(translated_lyrics));
    }
    return Ok(None);
}
