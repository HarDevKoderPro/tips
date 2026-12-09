FROM php:8.3-apache

RUN docker-php-ext-install pdo_mysql

COPY . /var/www/html/

# CSP en modo solo reporte (infra/csp.conf).
RUN a2enmod headers && cp /var/www/html/infra/csp.conf /etc/apache2/conf-available/csp.conf && a2enconf csp
