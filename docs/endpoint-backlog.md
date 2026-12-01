# Backlog endpoint marketplace

Daftar endpoint dari scope yang disiapkan untuk pengembangan berikutnya. Belum semuanya diimplementasikan.
Endpoint GET dicek izinnya lewat uji izin (permission sweep). Endpoint POST/DEL hanya dibuat setelah persetujuan eksplisit.

## Shopee Affiliate (AMS)
GET
- /api/v2/ams/get_open_campaign_added_product
- /api/v2/ams/get_open_campaign_not_added_product
- /api/v2/ams/get_auto_add_new_product_toggle_status
- /api/v2/ams/get_open_campaign_batch_task_result
- /api/v2/ams/get_optimization_suggestion_product
- /api/v2/ams/batch_get_products_suggested_rate
- /api/v2/ams/get_shop_suggested_rate
- /api/v2/ams/get_targeted_campaign_addable_product_list
- /api/v2/ams/get_recommended_affiliate_list
- /api/v2/ams/get_managed_affiliate_list
- /api/v2/ams/query_affiliate_list
- /api/v2/ams/get_targeted_campaign_list
- /api/v2/ams/get_targeted_campaign_settings
- /api/v2/ams/get_performance_data_update_time
- /api/v2/ams/get_shop_performance
- /api/v2/ams/get_product_performance
- /api/v2/ams/get_affiliate_performance (sudah diimplementasikan)
- /api/v2/ams/get_content_performance
- /api/v2/ams/get_campaign_key_metrics_performance
- /api/v2/ams/get_open_campaign_performance
- /api/v2/ams/get_targeted_campaign_performance
- /api/v2/ams/get_conversion_report
- /api/v2/ams/get_validation_list
- /api/v2/ams/get_validation_report

POST (tulis, perlu persetujuan)
- /api/v2/ams/batch_add_products_to_open_campaign
- /api/v2/ams/add_all_products_to_open_campaign
- /api/v2/ams/update_auto_add_new_product_setting
- /api/v2/ams/batch_edit_products_open_campaign_setting
- /api/v2/ams/edit_all_products_open_campaign_setting
- /api/v2/ams/batch_remove_products_open_campaign_setting
- /api/v2/ams/remove_all_products_open_campaign_setting
- /api/v2/ams/create_new_targeted_campaign
- /api/v2/ams/update_basic_info_of_targeted_campaign
- /api/v2/ams/edit_product_list_of_targeted_campaign
- /api/v2/ams/edit_affiliate_list_of_targeted_campaign
- /api/v2/ams/terminate_targeted_campaign

## Shopee Livestream
GET
- /api/v2/livestream/get_session_detail
- /api/v2/livestream/get_item_count
- /api/v2/livestream/get_item_list
- /api/v2/livestream/get_show_item
- /api/v2/livestream/get_like_item_list
- /api/v2/livestream/get_recent_item_list
- /api/v2/livestream/get_item_set_list
- /api/v2/livestream/get_item_set_item_list
- /api/v2/livestream/get_session_metric
- /api/v2/livestream/get_session_item_metric
- /api/v2/livestream/get_latest_comment_list

POST (tulis, perlu persetujuan)
- /api/v2/livestream/upload_image
- /api/v2/livestream/create_session
- /api/v2/livestream/update_session
- /api/v2/livestream/start_session
- /api/v2/livestream/end_session
- /api/v2/livestream/add_item_list
- /api/v2/livestream/delete_item_list
- /api/v2/livestream/update_item_list
- /api/v2/livestream/update_show_item
- /api/v2/livestream/delete_show_item
- /api/v2/livestream/apply_item_set
- /api/v2/livestream/post_comment
- /api/v2/livestream/ban_user_comment
- /api/v2/livestream/unban_user_comment

## Shopee Ads
GET
- /api/v2/ads/get_total_balance (sudah diuji: berhasil)
- /api/v2/ads/get_shop_toggle_info
- /api/v2/ads/get_recommended_keyword_list
- /api/v2/ads/get_recommended_item_list
- /api/v2/ads/get_all_cpc_ads_hourly_performance
- /api/v2/ads/get_all_cpc_ads_daily_performance
- /api/v2/ads/get_product_campaign_daily_performance
- /api/v2/ads/get_product_campaign_hourly_performance
- /api/v2/ads/get_product_level_campaign_id_list
- /api/v2/ads/get_product_level_campaign_setting_info
- /api/v2/ads/get_create_product_ad_budget_suggestion
- /api/v2/ads/get_product_recommended_roi_target
- /api/v2/ads/get_ads_facil_shop_rate
- /api/v2/ads/check_create_gms_product_campaign_eligibility

POST (tulis, perlu persetujuan)
- /api/v2/ads/create_auto_product_ads
- /api/v2/ads/edit_auto_product_ads
- /api/v2/ads/create_manual_product_ads
- /api/v2/ads/edit_manual_product_ad_keywords
- /api/v2/ads/edit_manual_product_ads
- /api/v2/ads/create_gms_product_campaign
- /api/v2/ads/edit_gms_product_campaign
- /api/v2/ads/list_gms_user_deleted_item
- /api/v2/ads/edit_gms_item_product_campaign
- /api/v2/ads/get_gms_campaign_performance (POST)
- /api/v2/ads/get_gms_item_performance (POST)

## TikTok Live & Video (analytics)
GET
- /analytics/202403/videos/performances
- /analytics/202510/shop/performance/{date}/performance_per_hour
- /analytics/202510/shop_lives/{live_id}/performance_per_minutes (sudah diimplementasikan)
- /analytics/202512/shop/{live_id}/products_performance (sudah diimplementasikan)
- /analytics/202509/shop_products/{product_id}/performance
- /analytics/202509/shop_skus/{sku_id}/performance
- /analytics/202509/shop_skus/performance
- /analytics/202509/shop_videos/{video_id}/performance
- /analytics/202509/shop_videos/{video_id}/products/performance
- /analytics/202502/live_rooms/{live_room_id}/* (view_trend, traffic, user_portraits, product_stats, interactive_trend, gmv_trend, core_stats)
- /analytics/202511/products/bestselling
- /analytics/202511/creators/bestselling
- /analytics/202511/videos/bestselling
- /analytics/202511/lives/bestselling
- /analytics/202605/shop_videos/performance
- /analytics/202605/shop_products/performance
- /analytics/202606/shop_performances/metrics
- /analytics/202606/shop_performances/metrics/{metric_code}/diagnosis
- /analytics/202606/shop_performances/metrics/{metric_code}/problem_details
- /analytics/202606/shop_performances/metrics/{metric_code}/top_items
- /analytics/202609/shop_lives/overview_performance (sudah diimplementasikan)
- /analytics/202609/shop_lives/performance (sudah diimplementasikan)
- /analytics/202609/shop_videos/batch_performance
- /analytics/202609/shop_videos/overview_performance
- /analytics/202609/shop/performance
- /analytics/202610/acc/* dan /analytics/202610/off_site/* (Ads, menunggu review)
- /analytics/202610/shop_performances/benefits
- /analytics/202610/shop_performances/overview
- /analytics/202611/ai_report/campaigns
- /analytics/202611/ai_report/catalog
- /analytics/202611/ai_report/rules

POST
- /analytics/202611/ai_report/data/query
- /analytics/202611/ai_report/dimension_options/search
- /analytics/202611/ai_report/query_config/validate

## TikTok Affiliate
GET
- /affiliate_creator/202508/profiles
- /affiliate_creator/202405/showcases/products
- /affiliate_creator/202412/samples/labels
- /affiliate_creator/202509/shop_products
- /affiliate_creator/202509/videos/{video_id}/status
- /affiliate_creator/202601/videos/precheck_tasks/{task_id}
- /affiliate_creator/202606/toko_product_mappers
- /affiliate_partner/202405/campaigns (dan detail, produk, performa)
- /affiliate_seller/202409/open_collaboration_settings
- /affiliate_seller/202410/open_collaborations/sample_rules
- /affiliate_seller/202508/open_collaborations/creator_content_details
- /affiliate_seller/202508/target_collaborations/{target_collaboration_id}
- /affiliate_seller/202412/conversations
- /affiliate_seller/202412/conversation/{conversation_id}/messages
- /affiliate_seller/202412/conversations/messages/list/newest
- /affiliate_seller/202512/sample_applications/deeplink
- /affiliate_seller/202603/compass/offline_tasks
- /affiliate_seller/202603/compass/offline_tasks/{task_id}/file
- /affiliate_seller/202608/conversations/group_counts
- /affiliate_seller/202607/creator_outreach/quota
- /affiliate_seller/202608/marketplace_creators/{creator_user_id}
- /affiliate_seller/202611/partner_campaigns
- /affiliate_seller/202611/partner_campaigns/{campaign_id}
- /affiliate_seller/202611/partner_campaigns/{campaign_id}/candidate_products
- /affiliate_seller/202611/partner_campaigns/{campaign_id}/products

POST
- /affiliate_creator/202410/orders/search
- /affiliate_creator/202505/orders/trace/search
- /affiliate_seller/202410/orders/search (pesanan affiliate seller; kebutuhan utama, belum punya parameter)
- /affiliate_seller/202412/open_collaborations/search
- /affiliate_seller/202508/target_collaborations/search
- /affiliate_seller/202508/sample_applications/search
- /affiliate_seller/202603/compass/offline_task
- /affiliate_seller/202608/marketplace_creators/search
- /affiliate_seller/202608/marketplace_creators/search/filter
- /affiliate_seller/202608/creator_outreach/records/query
- /affiliate_seller/202608/target_collaborations/creator_promotion_details/query
- /affiliate_seller/202610/creator_outreach/eligibility/check
- (tulis, perlu persetujuan) show, create, edit, remove, review, status, upload, map, dan seterusnya

## TikTok Finance
GET
- /finance/202309/statements
- /finance/202309/withdrawals
- /finance/202501/orders/{order_id}/statement_transactions
- /finance/202501/statements/{statement_id}/statement_transactions
- /finance/202507/orders/unsettled
- /finance/202605/payments
- /finance/202609/account_transactions
- /finance/202609/account_balances

## TikTok Fulfillment
GET
- /fulfillment/202309/orders/split_attributes
- /fulfillment/202309/combinable_packages/search
- /fulfillment/202309/packages/{package_id}/handover_time_slots
- /fulfillment/202309/packages/{package_id}/shipping_documents
- /fulfillment/202309/packages/{package_id}
- /fulfillment/202309/orders/{order_id}/tracking
- /fulfillment/202508/tts_tracking_validation

POST (tulis, perlu persetujuan)
- split, combine, uncombine, ship, deliver, upload, bundle, redeem callback, dan lainnya

POST (baca)
- /fulfillment/202309/packages/search
- /fulfillment/202309/orders/{order_id}/shipping_services/query
- /fulfillment/202607/orders/customs_info/query
- /fulfillment/202606/pod_details/get

## TikTok Logistik
GET
- /logistics/202309/warehouses
- /logistics/202309/global_warehouses
- /logistics/202309/warehouses/{warehouse_id}/delivery_options
- /logistics/202309/delivery_options/{delivery_option_id}/shipping_providers
- /logistics/202510/seller_templates
- /logistics/202604/orders/{order_id}/tracking
- /logistics/202606/seller_template/template_exist

## Hasil uji izin (permission sweep), 28 Nov 2026

Metode: setiap endpoint GET dipanggil tanpa parameter lewat probe internal. Respons yang sampai ke validasi parameter berarti akses lolos.

### Shopee (44 endpoint GET)
- **Shopee Affiliate (22 endpoint AMS):** semua sampai validasi parameter. Akses terbuka. Yang butuh parameter: performa, daftar affiliate, kampanye, validasi.
- **Shopee Ads (12 endpoint):** semua sampai validasi parameter. Akses terbuka. `get_total_balance` sudah berhasil.
- **Shopee Live (10 endpoint):** semua butuh `user_id`. Akses terbuka. Perlu dicari cara mendapatkan `user_id` seller.

### TikTok (50 endpoint GET tanpa placeholder)
Berhasil tanpa parameter tambahan:
- `/affiliate_seller/202409/open_collaboration_settings`
- `/affiliate_seller/202412/conversations/messages/list/newest`
- `/affiliate_seller/202607/creator_outreach/quota`
- `/affiliate_seller/202608/conversations/group_counts`
- `/analytics/202611/ai_report/campaigns`, `/catalog`, `/rules`
- `/logistics/202309/warehouses`
- `/logistics/202510/seller_templates`

Akses terbuka, tapi butuh parameter (kode 36009004):
- Affiliate creator, affiliate partner, dan sebagian besar affiliate seller
- Analitik toko: shop_videos, shop_products, shop_skus, bestselling (products, creators, videos)
- Keuangan: statements, withdrawals, unsettled, payments, account_balances, account_transactions
- Fulfillment dan logistik lainnya

Tidak didukung di region ID:
- `/analytics/202606/shop_performances/metrics` dan `/analytics/202610/shop_performances/*` (kode 38011502)
- `/analytics/202610/acc/*` dan `/analytics/202610/off_site/pixels` (kode 28001004)

Belum jelas:
- `/analytics/202511/lives/bestselling` (kode 28001022, pesan "date cannot be empty"). Kemungkinan akses terbuka dan hanya butuh parameter tanggal.

Catatan: endpoint POST belum diuji. Endpoint yang butuh placeholder (`{id}`) belum diuji.

## TikTok Ads (TikTok for Business, business-api.tiktok.com) — daftar dari user, 29 Nov 2026

Aplikasi: Scentplus Ads (status approved). Alur otorisasi berbeda dari TikTok Shop (app_id, bukan service_id).

### Baca (usulan dibangun dulu, belum diimplementasikan)
- Auth/akun: /oauth2/advertiser/get/, /advertiser/info/, /bc/get/, /bc/asset/get/, /bc/member/get/, /bc/partner/get/
- Saldo & biaya: /advertiser/balance/get/, /bc/balance/get/, /advertiser/transaction/get/, /bc/account/cost/get/, /bc/account/transaction/get/, /bc/transaction/get/
- Kampanye & iklan: /campaign/get/, /adgroup/get/, /ad/get/, /smart_plus/campaign/get/, /smart_plus/adgroup/get/, /smart_plus/ad/get/, /gmv_max/campaign/get/, /campaign/quota/get/
- Laporan: /report/integrated/get/, /reports/integrated/get/, /gmv_max/report/get/, /smart_plus/material_report/overview/, /smart_plus/material_report/breakdown/, /reports/ad_benchmark/get/, /report/task/check/, /report/task/download/ (laporan async)
- Audience & tools: /dmp/custom_audience/list/, /dmp/custom_audience/get/, /dmp/saved_audience/list/, /tool/diagnosis/get/, /campaign_label/get/, /ttms/account/list/

### Tulis / ubah (BELUM disetujui — jangan dibangun tanpa persetujuan per endpoint)
- Semua yang berawalan create, update, delete, status/update, budget/update, assign, unassign, invite, transfer, submit, upload, apply, promote, end, add, modify, subscribe, bind, link, unlink, share, cancel, appeal, dan task/create. Contoh: /campaign/create/, /campaign/update/, /adgroup/budget/update/, /dmp/custom_audience/create/, /bc/transfer/, /bc/advertiser/disable/.

### Catatan
- Measurement (/app/track/, /pixel/track/, /event/track/) dan Ad benchmark: di luar kebutuhan saat ini, belum dibahas.
- Redirect URL di portal harus mengarah ke endpoint callback sendiri (bukan root domain). Dibutuhkan keputusan user sebelum dibangun.
